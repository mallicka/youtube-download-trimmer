import { invoke } from "@tauri-apps/api/core";
import { nativeApi, type MediaResult } from "./tauriClient";

export type Preset = {
  format: "mp4" | "webm";
  level: "light" | "balanced" | "strong";
};

const rates = {
  light: { ratio: 0.9, audio: 192000 },
  balanced: { ratio: 0.65, audio: 128000 },
  strong: { ratio: 0.4, audio: 96000 },
};
const CHUNK = 1024 * 1024;

export async function convertVideo(
  jobId: string,
  video: MediaResult,
  preset: Preset,
  signal: AbortSignal,
  progress: (percent: number | null) => void,
): Promise<MediaResult> {
  const inputPath = video.filePath;
  const params = { jobId, inputPath, preset };
  const check = () => {
    if (signal.aborted) throw new Error("Conversion cancelled.");
  };
  progress(0);
  const size = await invoke<number>("begin_conversion", params);
  let conversion: import("mediabunny").Conversion | undefined;
  let input: import("mediabunny").Input | undefined;
  const cancel = () => { void conversion?.cancel(); };
  signal.addEventListener("abort", cancel);
  try {
    const mb = await import("mediabunny");
    check();
    // Native binary IPC keeps large videos off the JS heap. Both sides
    // bound each transfer, and the stream applies encoder backpressure.
    input = new mb.Input({
      formats: [mb.MP4, mb.QTFF, mb.WEBM, mb.MATROSKA],
      source: new mb.CustomSource({
        getSize: () => size,
        prefetchProfile: "fileSystem",
        read(start, end) {
          let offset = start;
          return new ReadableStream<Uint8Array>({
            async pull(controller) {
              check();
              const length = Math.min(CHUNK, end - offset);
              const bytes = await invoke<ArrayBuffer>("read_conversion", { jobId, offset, length });
              controller.enqueue(new Uint8Array(bytes));
              offset += length;
              if (offset >= end) controller.close();
            },
          });
        },
      }),
    });
    const target = new mb.StreamTarget(new WritableStream<import("mediabunny").StreamTargetChunk>({
      async write({ data, position }) {
        for (let i = 0; i < data.length; i += CHUNK) {
          check();
          await invoke("write_conversion", data.slice(i, i + CHUNK), {
            headers: { "x-job-id": jobId, "x-offset": String(position + i) },
          });
        }
      },
    }), { chunked: true, chunkSize: CHUNK });
    const mp4 = preset.format === "mp4";
    const output = new mb.Output({
      format: mp4 ? new mb.Mp4OutputFormat({ fastStart: false }) : new mb.WebMOutputFormat(),
      target,
    });
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("Video track unavailable.");
    const audioTrack = await input.getPrimaryAudioTrack();
    const rate = rates[preset.level];
    const duration = video.durationSec || await input.computeDuration();
    const total = Math.round((size * 8 * rate.ratio) / duration);
    const audio = audioTrack ? Math.min(rate.audio, Math.max(48000, Math.round(total / 4))) : 0;
    const bitrate = Math.max(64000, Math.min(100000000, total - audio));
    conversion = await mb.Conversion.init({
      input, output, tracks: "primary",
      video: { codec: mp4 ? "avc" : "vp9", forceTranscode: true, quality: new mb.Quality({ bitrate }) },
      audio: audioTrack ? {
        codec: mp4 ? "aac" : "opus", quality: new mb.Quality({ bitrate: audio }),
        forceTranscode: (await audioTrack.getAverageBitrate() ?? 0) > audio,
      } : { discard: true },
    });
    if (!conversion.isValid || !conversion.utilizedTracks.includes(track) ||
        (audioTrack && !conversion.utilizedTracks.includes(audioTrack))) {
      throw new Error("WebKit cannot encode all required tracks.");
    }
    check();
    conversion.onProgress = (fraction) => progress(Math.min(99, Math.round(fraction * 100)));
    await conversion.execute();
    check();
  } catch (err) {
    await invoke("discard_conversion", { jobId });
    check();
    console.warn("Mediabunny conversion unavailable, using FFmpeg.", err);
    progress(null);
    return nativeApi.startCompress(params);
  } finally {
    signal.removeEventListener("abort", cancel);
    input?.dispose();
  }
  // Never retry a commit failure. The file may already have been saved.
  return invoke<MediaResult>("finish_conversion", { jobId });
}

import { convertVideo, type Preset } from "../../native/convert";
import { useEffect, useRef, useState } from "react";
import {
  Play,
  Pause,
  Scissors,
  Camera,
  Minimize2,
  Volume2,
  VolumeX,
  SkipBack,
  SkipForward,
  FolderOpen,
  XCircle,
  CheckCircle2,
  FileVideo,
} from "lucide-react";
import {
  nativeApi,
  type JobProgressEvent,
  type MediaResult,
} from "../../native/tauriClient";
import { formatBytes, formatTimecode, parseTimecode } from "../../utils/format";

interface TrimmerViewProps {
  video: MediaResult | null;
  shortcutsEnabled: boolean;
  activeProgress: JobProgressEvent | null;
  onExportComplete: (result: MediaResult) => void;
  onOpenLocalFile: () => void;
  onBusyChange: (busy: boolean) => void;
}

const SPEEDS = [0.5, 1, 1.5, 2];

export function TrimmerView({
  video,
  shortcutsEnabled,
  activeProgress,
  onExportComplete,
  onOpenLocalFile,
  onBusyChange,
}: TrimmerViewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  const [duration, setDuration] = useState(video?.durationSec ?? 0);
  const [currentTime, setCurrentTime] = useState(0);
  const [inPoint, setInPoint] = useState(0);
  const [outPoint, setOutPoint] = useState(video?.durationSec ?? 0);
  const [inText, setInText] = useState(formatTimecode(0));
  const [outText, setOutText] = useState(formatTimecode(video?.durationSec ?? 0));
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [trimMode, setTrimMode] = useState<"fast" | "accurate">("fast");
  const [dragging, setDragging] = useState<"in" | "out" | "playhead" | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [preset, setPreset] = useState<Preset>({ format: "mp4", level: "balanced" });
  const [conversionProgress, setConversionProgress] = useState<number | null>(null);
  const controller = useRef<AbortController | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [lastExport, setLastExport] = useState<MediaResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fps = video?.frameRate && video.frameRate > 0 ? video.frameRate : 30;
  const playableSrc = video ? nativeApi.toPlayableUrl(video.filePath) : "";

  useEffect(() => {
    const dur = video?.durationSec ?? 0;
    setDuration(dur);
    setCurrentTime(0);
    setInPoint(0);
    setOutPoint(dur);
    setInText(formatTimecode(0));
    setOutText(formatTimecode(dur));
    setPlaying(false);
    setLastExport(null);
    setError(null);
  }, [video?.filePath]);

  // Global keyboard shortcuts while Trimmer is open
  useEffect(() => {
    if (!video || !shortcutsEnabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) {
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "i" || e.key === "I" || e.key === "[") {
        e.preventDefault();
        applyInPoint(currentTime);
      } else if (e.key === "o" || e.key === "O" || e.key === "]") {
        e.preventDefault();
        applyOutPoint(currentTime);
      } else if (e.key === ",") {
        e.preventDefault();
        seekTo(Math.max(0, currentTime - 1 / fps));
      } else if (e.key === ".") {
        e.preventDefault();
        seekTo(Math.min(duration, currentTime + 1 / fps));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        seekTo(Math.max(0, currentTime - 5));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        seekTo(Math.min(duration, currentTime + 5));
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        toggleMute();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [video, shortcutsEnabled, currentTime, duration, inPoint, outPoint, fps, playing, muted]);

  // Pointer dragging on timeline
  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || duration <= 0) return;
      const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      const t = ratio * duration;
      if (dragging === "in") {
        applyInPoint(Math.min(t, outPoint - 0.2));
      } else if (dragging === "out") {
        applyOutPoint(Math.max(t, inPoint + 0.2));
      } else {
        seekTo(t);
      }
    };
    const onUp = () => setDragging(null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [dragging, duration, inPoint, outPoint]);

  function seekTo(t: number) {
    const clamped = Math.min(duration, Math.max(0, t));
    setCurrentTime(clamped);
    if (videoRef.current) {
      videoRef.current.currentTime = clamped;
    }
  }

  function applyInPoint(t: number) {
    const clamped = Math.min(Math.max(0, t), Math.max(0, outPoint - 0.1));
    setInPoint(clamped);
    setInText(formatTimecode(clamped));
  }

  function applyOutPoint(t: number) {
    const clamped = Math.max(Math.min(duration, t), Math.min(duration, inPoint + 0.1));
    setOutPoint(clamped);
    setOutText(formatTimecode(clamped));
  }

  function togglePlay() {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => setError("Playback unavailable. Try compressing to H.264."));
    } else {
      el.pause();
      setPlaying(false);
    }
  }

  function toggleMute() {
    const next = !muted;
    setMuted(next);
    if (videoRef.current) videoRef.current.muted = next;
  }

  function cycleSpeed() {
    const idx = SPEEDS.indexOf(speed);
    const next = SPEEDS[(idx + 1) % SPEEDS.length];
    setSpeed(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
  }

  async function handleTrimExport() {
    if (!video) return;
    const jobId = crypto.randomUUID();
    setActiveJobId(jobId);
    setLastExport(null);
    onBusyChange(true);
    setError(null);
    try {
      const res = await nativeApi.startTrim({
        jobId,
        inputPath: video.filePath,
        startSec: inPoint,
        endSec: outPoint,
        mode: trimMode,
      });
      setLastExport(res);
      onExportComplete(res);
    } catch (e) {
      const msg = String(e);
      if (!msg.toLowerCase().includes("cancelled")) setError(msg);
    } finally {
      setActiveJobId(null);
      onBusyChange(false);
    }
  }

  async function handleCompress() {
    if (!video) return;
    const jobId = crypto.randomUUID();
    setActiveJobId(jobId);
    setLastExport(null);
    onBusyChange(true);
    setError(null);
    controller.current = new AbortController();
    try {
      const res = await convertVideo(jobId, video, preset, controller.current.signal, setConversionProgress);
      setLastExport(res);
      onExportComplete(res);
    } catch (e) {
      const msg = String(e);
      if (!msg.toLowerCase().includes("cancelled")) setError(msg);
    } finally {
      controller.current = null;
      setConversionProgress(null);
      setActiveJobId(null);
      onBusyChange(false);
    }
  }

  async function handleCaptureFrame() {
    if (!video) return;
    setError(null);
    setLastExport(null);
    setCapturing(true);
    onBusyChange(true);
    try {
      const res = await nativeApi.captureFrame({
        inputPath: video.filePath,
        timestampSec: Math.min(currentTime, Math.max(0, (video.durationSec || duration) - 1 / fps - 0.001)),
      });
      setLastExport(res);
      onExportComplete(res);
    } catch (e) {
      setError(String(e));
    } finally {
      setCapturing(false);
      onBusyChange(false);
    }
  }

  if (!video) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-800 bg-white/60 dark:bg-zinc-900/50 p-12 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-500">
          <Scissors className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            No video loaded in Trimmer
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Download a YouTube video first, or open any local MP4 / MOV / MKV file directly.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpenLocalFile()}
          className="inline-flex items-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2.5 text-xs font-semibold text-white"
        >
          <FileVideo className="w-4 h-4" />
          Open Local Video…
        </button>
      </div>
    );
  }

  const inPct = duration > 0 ? (inPoint / duration) * 100 : 0;
  const outPct = duration > 0 ? (outPoint / duration) * 100 : 100;
  const playPct = duration > 0 ? (currentTime / duration) * 100 : 0;
  const clipDuration = Math.max(0, outPoint - inPoint);
  const nativeProgress = activeProgress?.jobId === activeJobId ? activeProgress : null;
  const percent = conversionProgress ?? nativeProgress?.percent ?? 0;
  const busy = capturing || activeJobId !== null;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* Video Stage */}
      <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 overflow-hidden shadow-sm">
        <div className="flex items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 px-5 py-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              {video.title}
            </h2>
            <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
              {video.filePath} · {formatBytes(video.fileSizeBytes)} · {fps} fps
            </p>
          </div>
          <button
            type="button"
            onClick={() => void nativeApi.revealFile(video.filePath).catch((err) => setError(String(err)))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 shrink-0"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Reveal Source
          </button>
        </div>

        <div className="relative bg-black aspect-video max-h-[420px] w-full flex items-center justify-center">
          {playableSrc ? (
            <video
              ref={videoRef}
              src={playableSrc}
              onClick={togglePlay}
              onLoadedMetadata={(e) => {
                const dur = e.currentTarget.duration;
                if (Number.isFinite(dur) && dur > 0) {
                  setDuration(dur);
                  setOutPoint(dur);
                  setOutText(formatTimecode(dur));
                }
              }}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onError={() => setError("This video cannot be previewed here. Try converting to MP4 and open the result from History.")}
              className="h-full w-full object-contain cursor-pointer"
            />
          ) : (
            <div className="text-center space-y-2 p-8">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400">
                <Play className="w-7 h-7 fill-current" />
              </div>
              <p className="text-xs font-medium text-zinc-300">
                Interactive Timeline Preview ({formatTimecode(duration, false)})
              </p>
              <p className="text-[11px] text-zinc-500">
                Native asset-protocol playback runs inside the Tauri desktop app.
              </p>
            </div>
          )}
        </div>

        {/* Transport & Interactive Range Timeline */}
        <div className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? "Pause" : "Play"}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-600 hover:bg-rose-500 text-white"
              >
                {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
              </button>
              <button
                type="button"
                onClick={() => seekTo(Math.max(0, currentTime - 1 / fps))}
                title="Previous frame (,)"
                className="rounded-lg border border-zinc-200 dark:border-zinc-700 p-2 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => seekTo(Math.min(duration, currentTime + 1 / fps))}
                title="Next frame (.)"
                className="rounded-lg border border-zinc-200 dark:border-zinc-700 p-2 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <SkipForward className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? "Unmute" : "Mute"}
                className="rounded-lg border border-zinc-200 dark:border-zinc-700 p-2 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={cycleSpeed}
                className="rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 py-1.5 font-mono text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                {speed}x
              </button>
            </div>

            <div className="flex items-center gap-3 font-mono text-xs">
              <span className="text-zinc-900 dark:text-zinc-100 font-semibold">
                {formatTimecode(currentTime)}
              </span>
              <span className="text-zinc-400">/</span>
              <span className="text-zinc-500 dark:text-zinc-400">{formatTimecode(duration)}</span>
              <span className="rounded-md bg-rose-500/15 px-2 py-0.5 text-rose-600 dark:text-rose-400 font-semibold">
                Clip {formatTimecode(clipDuration)}
              </span>
            </div>
          </div>

          {/* Visual Trim Range Track */}
          <div
            ref={trackRef}
            onPointerDown={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
              seekTo(ratio * duration);
              setDragging("playhead");
            }}
            className="relative h-12 rounded-xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 cursor-pointer select-none touch-none"
          >
            {/* Selected Trim Region */}
            <div
              className="absolute top-0 bottom-0 rounded-lg bg-rose-500/20 border-y-2 border-rose-500"
              style={{ left: `${inPct}%`, width: `${Math.max(0.5, outPct - inPct)}%` }}
            />

            {/* In-point Handle */}
            <button
              type="button"
              aria-label="Drag trim start handle"
              onPointerDown={(e) => {
                e.stopPropagation();
                setDragging("in");
              }}
              style={{ left: `calc(${inPct}% - 7px)` }}
              className="absolute -top-1 -bottom-1 z-20 w-3.5 rounded-md bg-white dark:bg-zinc-100 border-2 border-rose-500 shadow cursor-ew-resize"
            />

            {/* Out-point Handle */}
            <button
              type="button"
              aria-label="Drag trim end handle"
              onPointerDown={(e) => {
                e.stopPropagation();
                setDragging("out");
              }}
              style={{ left: `calc(${outPct}% - 7px)` }}
              className="absolute -top-1 -bottom-1 z-20 w-3.5 rounded-md bg-white dark:bg-zinc-100 border-2 border-rose-500 shadow cursor-ew-resize"
            />

            {/* Playhead Needle */}
            <div
              style={{ left: `${playPct}%` }}
              className="pointer-events-none absolute -top-1.5 -bottom-1.5 z-10 w-0.5 bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]"
            />
          </div>

          {/* Precise Timecode Inputs & Mode */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
            <div className="flex items-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 px-3 py-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                In
              </span>
              <input
                type="text"
                value={inText}
                onChange={(e) => setInText(e.target.value)}
                onBlur={() => {
                  const parsed = parseTimecode(inText);
                  if (parsed !== null) applyInPoint(parsed);
                  else setInText(formatTimecode(inPoint));
                }}
                className="w-full bg-transparent font-mono text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => applyInPoint(currentTime)}
                title="Set In-point to playhead (I)"
                className="rounded-md bg-zinc-200 dark:bg-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-300 dark:hover:bg-zinc-700 shrink-0"
              >
                Set [
              </button>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 px-3 py-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Out
              </span>
              <input
                type="text"
                value={outText}
                onChange={(e) => setOutText(e.target.value)}
                onBlur={() => {
                  const parsed = parseTimecode(outText);
                  if (parsed !== null) applyOutPoint(parsed);
                  else setOutText(formatTimecode(outPoint));
                }}
                className="w-full bg-transparent font-mono text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => applyOutPoint(currentTime)}
                title="Set Out-point to playhead (O)"
                className="rounded-md bg-zinc-200 dark:bg-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-300 dark:hover:bg-zinc-700 shrink-0"
              >
                Set ]
              </button>
            </div>

            <div className="flex items-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 p-1">
              <button
                type="button"
                aria-pressed={trimMode === "fast"}
                onClick={() => setTrimMode("fast")}
                className={`flex-1 rounded-lg py-1.5 text-xs font-medium transition-colors ${
                  trimMode === "fast"
                    ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm"
                    : "text-zinc-500 dark:text-zinc-400"
                }`}
              >
                Fast Copy
              </button>
              <button
                type="button"
                aria-pressed={trimMode === "accurate"}
                onClick={() => setTrimMode("accurate")}
                className={`flex-1 rounded-lg py-1.5 text-xs font-medium transition-colors ${
                  trimMode === "accurate"
                    ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm"
                    : "text-zinc-500 dark:text-zinc-400"
                }`}
              >
                Frame-Accurate
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
            <div className="mr-auto self-center">
              <h3 className="text-sm font-semibold">Convert full video</h3>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                {preset.format === "mp4" ? "H.264 + AAC" : "VP9 + Opus"} · Mediabunny with FFmpeg fallback
              </p>
            </div>
            <label className="grid gap-1 text-xs font-medium">
              Format
              <select
                disabled={busy}
                value={preset.format}
                onChange={(e) => setPreset({ ...preset, format: e.target.value as Preset["format"] })}
                className="rounded-lg border border-zinc-300 bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-800"
              >
                <option value="mp4">MP4</option>
                <option value="webm">WebM</option>
              </select>
            </label>
            <label className="grid gap-1 text-xs font-medium">
              Compression
              <select
                disabled={busy}
                value={preset.level}
                onChange={(e) => setPreset({ ...preset, level: e.target.value as Preset["level"] })}
                className="rounded-lg border border-zinc-300 bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-800"
              >
                <option value="light">Light · Higher quality</option>
                <option value="balanced">Balanced</option>
                <option value="strong">Strong · Smaller file</option>
              </select>
            </label>
            <button type="button" disabled={busy} onClick={() => void handleCompress()}
              className="inline-flex items-center gap-2 rounded-xl border border-zinc-300 px-4 py-2.5 text-xs font-medium hover:bg-zinc-100 disabled:opacity-45 dark:border-zinc-700 dark:hover:bg-zinc-800">
              <Minimize2 className="h-4 w-4" />
              Convert to {preset.format === "mp4" ? "MP4" : "WebM"}
            </button>
          </div>

          {/* Export progress */}
          {activeJobId && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-900 dark:text-zinc-100">
                  {conversionProgress !== null ? "Converting with Mediabunny…" : `FFmpeg · ${nativeProgress?.message || "Starting…"}`}
                </span>
                <span className="font-mono text-zinc-500">
                  {percent.toFixed(0)}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-rose-500 transition-all duration-150"
                  style={{ width: `${Math.max(4, percent)}%` }}
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    controller.current?.abort();
                    void nativeApi.cancelJob(activeJobId);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 dark:border-zinc-700 px-2.5 py-1 text-xs text-zinc-700 dark:text-zinc-300"
                >
                  <XCircle className="w-3.5 h-3.5 text-rose-500" />
                  Cancel
                </button>
              </div>
            </div>
          )}

          {lastExport && !busy && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <div className="min-w-0 text-xs">
                  <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                    Saved {lastExport.title} ({formatBytes(lastExport.fileSizeBytes)})
                  </p>
                  <p className="font-mono text-[11px] text-emerald-800/80 dark:text-emerald-300/80 truncate">
                    {lastExport.filePath}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void nativeApi.revealFile(lastExport.filePath).catch((err) => setError(String(err)))}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white shrink-0"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Reveal in Finder
              </button>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Export CTAs */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={busy || clipDuration <= 0.05}
              onClick={() => void handleTrimExport()}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-rose-600 to-orange-500 hover:from-rose-500 hover:to-orange-400 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-rose-600/20 disabled:opacity-45"
            >
              <Scissors className="w-4 h-4" />
              Export Trim ({formatTimecode(clipDuration)})
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCaptureFrame()}
              className="inline-flex items-center gap-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-4 py-2.5 text-xs font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-700 disabled:opacity-45"
            >
              <Camera className="w-4 h-4" />
              Save Frame PNG
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

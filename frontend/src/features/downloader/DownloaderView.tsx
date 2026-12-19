import { useState } from "react";
import {
  Search,
  Download,
  FolderOpen,
  XCircle,
  Film,
  Music,
  Sparkles,
  FileVideo,
  AlertTriangle,
  Scissors,
} from "lucide-react";
import {
  nativeApi,
  type JobProgressEvent,
  type MediaResult,
  type ToolchainStatus,
  type VideoMetadata,
} from "../../native/tauriClient";
import { formatTimecode } from "../../utils/format";

interface DownloaderViewProps {
  toolchain: ToolchainStatus | null;
  outputDir: string;
  onChangeOutputDir: (dir: string) => void;
  onOpenSettings: () => void;
  activeProgress: JobProgressEvent | null;
  onDownloadComplete: (result: MediaResult, openInTrimmer: boolean) => void;
  onOpenLocalFile: () => void;
  onBusyChange: (busy: boolean) => void;
}

const QUALITY_OPTIONS = [
  { id: "best", label: "Best MP4", hint: "Up to 4K", icon: Sparkles },
  { id: "1080p", label: "1080p MP4", hint: "Full HD", icon: Film },
  { id: "720p", label: "720p MP4", hint: "Compact HD", icon: Film },
  { id: "audio_m4a", label: "Audio M4A", hint: "AAC", icon: Music },
  { id: "audio_mp3", label: "Audio MP3", hint: "Universal", icon: Music },
] as const;

export function DownloaderView({
  toolchain,
  outputDir,
  onChangeOutputDir,
  onOpenSettings,
  activeProgress,
  onDownloadComplete,
  onOpenLocalFile,
  onBusyChange,
}: DownloaderViewProps) {
  const [url, setUrl] = useState("");
  const [quality, setQuality] = useState<string>("1080p");
  const [metadata, setMetadata] = useState<VideoMetadata | null>(null);
  const [fetchingMeta, setFetchingMeta] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [saved, setSaved] = useState<string | null>(null);
  const audioOnly = quality.startsWith("audio_");
  const isDownloading = activeJobId !== null;
  const toolsReady = toolchain?.ready ?? false;

  async function handleInspect() {
    if (!url.trim()) return;
    setFetchingMeta(true);
    setError(null);
    try {
      const info = await nativeApi.fetchVideoMetadata(url.trim());
      setMetadata(info);
    } catch (e) {
      setError(String(e));
      setMetadata(null);
    } finally {
      setFetchingMeta(false);
    }
  }

  async function handleDownload(openInTrimmer: boolean) {
    if (!url.trim()) {
      setError("Paste a YouTube link first.");
      return;
    }
    setSaved(null);
    const jobId = crypto.randomUUID();
    setActiveJobId(jobId);
    onBusyChange(true);
    setError(null);
    try {
      const result = await nativeApi.startDownload({
        jobId,
        url: url.trim(),
        quality,
        titleHint: metadata?.title ?? null,
      });
      setSaved(result.filePath);
      onDownloadComplete(result, openInTrimmer);
    } catch (e) {
      const msg = String(e);
      if (!msg.toLowerCase().includes("cancelled")) {
        setError(msg);
      }
    } finally {
      setActiveJobId(null);
      onBusyChange(false);
    }
  }

  async function handleCancel() {
    if (!activeJobId) return;
    await nativeApi.cancelJob(activeJobId);
  }

  async function handlePickFolder() {
    const picked = await nativeApi.pickPath("directory");
    if (picked) onChangeOutputDir(picked);
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {!toolsReady && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
            <div className="text-xs">
              <p className="font-semibold text-amber-900 dark:text-amber-200">
                yt-dlp or ffmpeg was not detected
              </p>
              <p className="text-amber-800/80 dark:text-amber-300/80">
                Install via Homebrew (<code className="font-mono">brew install yt-dlp ffmpeg</code>) or set custom paths in Settings.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="rounded-lg bg-amber-500 hover:bg-amber-400 px-3 py-1.5 text-xs font-semibold text-zinc-950"
          >
            Configure Paths
          </button>
        </div>
      )}

      {/* Main URL card */}
      <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              Download &amp; Prepare Video
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Paste any YouTube URL to preview metadata, download locally, and jump straight into the frame-accurate trimmer.
            </p>
          </div>
          <button
            type="button"
            disabled={isDownloading || fetchingMeta}
            onClick={() => onOpenLocalFile()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/80 px-3 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <FileVideo className="w-3.5 h-3.5 text-rose-500" />
            Open Local Video…
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleInspect();
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="url"
            value={url}
            onChange={(e) => { setUrl(e.target.value); setMetadata(null); setError(null); setSaved(null); }}
            placeholder="https://www.youtube.com/watch?v=..."
            aria-label="YouTube video URL"
            disabled={isDownloading || fetchingMeta}
            className="flex-1 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-4 py-3 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:border-rose-500"
          />
          <button
            type="submit"
            disabled={!url.trim() || fetchingMeta || isDownloading || !toolsReady}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-4 py-3 text-sm font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-700 disabled:opacity-45"
          >
            <Search className="w-4 h-4" />
            {fetchingMeta ? "Fetching…" : "Preview"}
          </button>
        </form>

        {/* Metadata Preview */}
        {metadata && (
          <div className="flex flex-col sm:flex-row gap-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/70 p-4">
            <div className="relative w-full sm:w-48 aspect-video rounded-lg overflow-hidden bg-zinc-900 shrink-0 flex items-center justify-center border border-zinc-800">
              {metadata.thumbnailUrl ? (
                <img
                  src={metadata.thumbnailUrl}
                  alt={metadata.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Film className="w-8 h-8 text-zinc-600" />
              )}
              <span className="absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[11px] font-medium text-white">
                {formatTimecode(metadata.durationSec, false)}
              </span>
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 line-clamp-2">
                {metadata.title}
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">{metadata.uploader}</p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {metadata.availableHeights.slice(0, 5).map((h) => (
                  <span
                    key={h}
                    className="rounded-md bg-zinc-200/80 dark:bg-zinc-800 px-2 py-0.5 font-mono text-[11px] text-zinc-700 dark:text-zinc-300"
                  >
                    {h}p
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Format / Quality Selector */}
        <div className="space-y-2">
          <span className="block text-xs font-medium text-zinc-600 dark:text-zinc-400">
            Format &amp; Quality
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {QUALITY_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const selected = quality === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isDownloading || fetchingMeta}
                  onClick={() => setQuality(opt.id)}
                  className={`flex flex-col items-start gap-0.5 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                    selected
                      ? "border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                      : "border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/50 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </div>
                  <span className="text-[11px] opacity-75">{opt.hint}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Output directory */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60 px-3.5 py-2.5">
          <div className="min-w-0 flex items-center gap-2 text-xs">
            <FolderOpen className="w-4 h-4 text-zinc-400 shrink-0" />
            <span className="text-zinc-500 dark:text-zinc-400 shrink-0">Save to:</span>
            <span className="font-mono text-zinc-800 dark:text-zinc-200 truncate">{outputDir}</span>
          </div>
          <button
            type="button"
            disabled={isDownloading || fetchingMeta}
            onClick={() => void handlePickFolder()}
            className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline shrink-0"
          >
            Change folder
          </button>
        </div>

        {/* Progress Bar */}
        {isDownloading && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-900 dark:text-zinc-100">
                {activeProgress?.message || "Starting download…"}
              </span>
              <div className="flex items-center gap-3 font-mono text-zinc-500 dark:text-zinc-400">
                {activeProgress?.speed && <span>{activeProgress.speed}</span>}
                {activeProgress?.eta && <span>ETA {activeProgress.eta}</span>}
                <span>{(activeProgress?.percent ?? 0).toFixed(1)}%</span>
              </div>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-rose-500 to-orange-500 transition-all duration-150"
                style={{ width: `${Math.max(3, activeProgress?.percent ?? 5)}%` }}
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void handleCancel()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <XCircle className="w-3.5 h-3.5 text-rose-500" />
                Cancel Download
              </button>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300"
          >
            {error}
          </div>
        )}

        {saved && <p role="status" className="break-all text-xs text-emerald-600 dark:text-emerald-300">Saved {saved}</p>}

        {/* Action buttons */}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            disabled={audioOnly || !url.trim() || fetchingMeta || isDownloading || !toolsReady}
            onClick={() => void handleDownload(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-rose-600 to-orange-500 hover:from-rose-500 hover:to-orange-400 px-5 py-3 text-sm font-semibold text-white shadow-md shadow-rose-600/20 disabled:opacity-45"
          >
            <Scissors className="w-4 h-4" />
            Download &amp; Trim
          </button>
          <button
            type="button"
            disabled={!url.trim() || fetchingMeta || isDownloading || !toolsReady}
            onClick={() => void handleDownload(false)}
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-4 py-3 text-sm font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-700 disabled:opacity-45"
          >
            <Download className="w-4 h-4" />
            Download Only
          </button>
        </div>
      </section>
    </div>
  );
}

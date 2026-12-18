import { useState } from "react";
import {
  X,
  RefreshCw,
  FolderOpen,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Terminal,
  RotateCcw,
} from "lucide-react";
import {
  nativeApi,
  type AppSettings,
  type BinaryStatus,
  type PlatformInfo,
  type ToolchainStatus,
} from "../../native/tauriClient";

interface SettingsModalProps {
  settings: AppSettings;
  toolchain: ToolchainStatus | null;
  platform: PlatformInfo | null;
  onClose: () => void;
  onSaved: (settings: AppSettings, status: ToolchainStatus) => void;
}

function sourceBadge(source: BinaryStatus["source"]): string {
  switch (source) {
    case "homebrew":
      return "Homebrew";
    case "custom":
      return "Custom Path";
    case "path":
      return "System PATH";
    case "winget":
      return "WinGet";
    case "scoop":
      return "Scoop";
    case "chocolatey":
      return "Chocolatey";
    case "system":
      return "System";
    default:
      return "Not Found";
  }
}

export function SettingsModal({
  settings,
  toolchain,
  platform,
  onClose,
  onSaved,
}: SettingsModalProps) {
  const [ytdlpPath, setYtdlpPath] = useState(settings.ytdlpPath ?? "");
  const [ffmpegPath, setFfmpegPath] = useState(settings.ffmpegPath ?? "");
  const [outputDir, setOutputDir] = useState(
    settings.outputDir ?? platform?.defaultOutputDir ?? ""
  );
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localStatus, setLocalStatus] = useState<ToolchainStatus | null>(toolchain);

  async function applyAndDetect(nextOverride?: Partial<AppSettings>) {
    setBusy(true);
    setError(null);
    try {
      const next: AppSettings = {
        ...settings,
        ytdlpPath: (nextOverride?.ytdlpPath !== undefined ? nextOverride.ytdlpPath : ytdlpPath.trim()) || null,
        ffmpegPath: (nextOverride?.ffmpegPath !== undefined ? nextOverride.ffmpegPath : ffmpegPath.trim()) || null,
        outputDir: (nextOverride?.outputDir !== undefined ? nextOverride.outputDir : outputDir.trim()) || null,
      };
      const status = await nativeApi.saveSettings(next);
      setLocalStatus(status);
      onSaved(next, status);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function browseBinary(which: "ytdlp" | "ffmpeg") {
    const picked = await nativeApi.pickFile(
      which === "ytdlp" ? "Select yt-dlp executable" : "Select ffmpeg executable"
    );
    if (!picked) return;
    if (which === "ytdlp") {
      setYtdlpPath(picked);
      await applyAndDetect({ ytdlpPath: picked });
    } else {
      setFfmpegPath(picked);
      await applyAndDetect({ ffmpegPath: picked });
    }
  }

  async function browseOutputDir() {
    const picked = await nativeApi.pickDirectory("Choose default export folder");
    if (!picked) return;
    setOutputDir(picked);
    await applyAndDetect({ outputDir: picked });
  }

  async function copyInstallCmd() {
    const cmd = platform?.installCommand ?? "brew install yt-dlp ffmpeg";
    try {
      await navigator.clipboard.writeText(cmd);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors in headless mode
    }
  }

  const renderBinaryCard = (
    label: string,
    key: "ytdlp" | "ffmpeg",
    status: BinaryStatus | undefined,
    value: string,
    setValue: (v: string) => void
  ) => {
    const ok = status?.found ?? false;
    return (
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {label}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  ok
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                }`}
              >
                {ok ? <CheckCircle2 className="w-3 h-3" /> : <AlertCircle className="w-3 h-3" />}
                {status ? sourceBadge(status.source) : "Checking..."}
              </span>
            </div>
            {status?.path && (
              <p className="mt-1 font-mono text-xs text-zinc-600 dark:text-zinc-400 break-all">
                {status.path}
              </p>
            )}
            {status?.version && (
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400 truncate max-w-lg">
                {status.version}
              </p>
            )}
            {status?.error && !ok && (
              <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">{status.error}</p>
            )}
          </div>
          {value && (
            <button
              type="button"
              onClick={() => {
                setValue("");
                void applyAndDetect(key === "ytdlp" ? { ytdlpPath: null } : { ffmpegPath: null });
              }}
              title="Reset to auto-detect"
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 px-2 py-1 text-xs text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <RotateCcw className="w-3 h-3" />
              Auto
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={
              key === "ytdlp"
                ? "Auto-detected (e.g. /opt/homebrew/bin/yt-dlp)"
                : "Auto-detected (e.g. /opt/homebrew/bin/ffmpeg)"
            }
            className="flex-1 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400"
          />
          <button
            type="button"
            onClick={() => void browseBinary(key)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-700"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Browse…
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="settings-title" className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
              Toolchains &amp; Preferences
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Auto-detects Homebrew (<code className="font-mono">/opt/homebrew/bin</code>,{" "}
              <code className="font-mono">/usr/local/bin</code>) and system PATH, or point to your own binaries.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          {renderBinaryCard("yt-dlp", "ytdlp", localStatus?.ytdlp, ytdlpPath, setYtdlpPath)}
          {renderBinaryCard("ffmpeg", "ffmpeg", localStatus?.ffmpeg, ffmpegPath, setFfmpegPath)}
        </div>

        {!localStatus?.ready && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
              <Terminal className="w-4 h-4" />
              <span>{platform?.installLabel ?? "Install missing tools with Homebrew"}</span>
            </div>
            <p className="text-xs text-amber-900/80 dark:text-amber-200/80">
              Run this command in Terminal, then click Re-detect below:
            </p>
            <div className="flex items-center justify-between gap-2 rounded-lg bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100">
              <code>{platform?.installCommand ?? "brew install yt-dlp ffmpeg"}</code>
              <button
                type="button"
                onClick={() => void copyInstallCmd()}
                className="inline-flex items-center gap-1 rounded-md bg-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
        )}

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 p-4 space-y-2">
          <label className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            Default Output Folder
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={outputDir}
              onChange={(e) => setOutputDir(e.target.value)}
              placeholder={platform?.defaultOutputDir ?? "~/Downloads"}
              className="flex-1 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-900 dark:text-zinc-100"
            />
            <button
              type="button"
              onClick={() => void browseOutputDir()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-700"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Choose…
            </button>
          </div>
        </div>

        {error && (
          <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-zinc-200 dark:border-zinc-800">
          <button
            type="button"
            disabled={busy}
            onClick={() => void applyAndDetect()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 px-3.5 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? "animate-spin" : ""}`} />
            Re-detect Binaries
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-3.5 py-2 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              Close
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                await applyAndDetect();
                onClose();
              }}
              className="rounded-lg bg-rose-600 hover:bg-rose-500 px-4 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-50"
            >
              Save &amp; Apply
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

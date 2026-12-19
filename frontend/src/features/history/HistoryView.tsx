import { useState } from "react";
import { FolderOpen, Scissors, Trash2, Film, Camera, Minimize2, Download } from "lucide-react";
import { isVideoFile, nativeApi, type HistoryItem } from "../../native/tauriClient";
import { formatBytes, formatRelativeDate, formatTimecode } from "../../utils/format";

interface HistoryViewProps {
  items: HistoryItem[];
  onOpenInTrimmer: (item: HistoryItem) => void;
  onRemoveItem: (id: string) => void;
  onClearAll: () => void;
}

function kindMeta(kind: HistoryItem["kind"]) {
  switch (kind) {
    case "trim":
      return { label: "Trim", icon: Scissors, color: "bg-rose-500/15 text-rose-600 dark:text-rose-400" };
    case "compress":
      return { label: "Compressed", icon: Minimize2, color: "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400" };
    case "frame":
      return { label: "Frame PNG", icon: Camera, color: "bg-amber-500/15 text-amber-600 dark:text-amber-400" };
    default:
      return { label: "Download", icon: Download, color: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" };
  }
}

export function HistoryView({
  items,
  onOpenInTrimmer,
  onRemoveItem,
  onClearAll,
}: HistoryViewProps) {
  const [error, setError] = useState<string | null>(null);
  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-800 bg-white/60 dark:bg-zinc-900/50 p-12 text-center space-y-2">
        <Film className="w-8 h-8 mx-auto text-zinc-400" />
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
          No recent exports yet
        </h2>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Downloaded videos, trimmed clips, compressed files, and saved frames will appear here.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Recent Activity
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {items.length} local {items.length === 1 ? "item" : "items"} saved on disk
          </p>
        </div>
        <button
          type="button"
          onClick={onClearAll}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Clear History
        </button>
      </div>

      {error && <p role="alert" className="text-sm text-rose-500">{error}</p>}
      <ul className="space-y-2.5">
        {items.map((item) => {
          const meta = kindMeta(item.kind);
          const Icon = meta.icon;
          const isVideo = isVideoFile(item.filePath);
          return (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 px-4 py-3.5 shadow-sm"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${meta.color}`}
                  >
                    <Icon className="w-3 h-3" />
                    {meta.label}
                  </span>
                  <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                    {item.title}
                  </span>
                </div>
                <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                  {item.filePath}
                </p>
                <div className="flex items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span>{formatBytes(item.fileSizeBytes)}</span>
                  {item.durationSec !== null && (
                    <span>{formatTimecode(item.durationSec, false)}</span>
                  )}
                  <span>{formatRelativeDate(item.createdAt)}</span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isVideo && (
                  <button
                    type="button"
                    onClick={() => onOpenInTrimmer(item)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600/10 hover:bg-rose-600/20 px-3 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400"
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    Trim
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    void nativeApi.revealFile(item.filePath).catch((err) => setError(String(err)));
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Reveal
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveItem(item.id)}
                  aria-label="Remove from history"
                  className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-rose-500"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

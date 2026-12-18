import { X } from "lucide-react";

const SHORTCUTS = [
  { keys: ["Space"], action: "Play / Pause video" },
  { keys: ["I", "["], action: "Set Trim In-point at playhead" },
  { keys: ["O", "]"], action: "Set Trim Out-point at playhead" },
  { keys: [","], action: "Step 1 frame backward" },
  { keys: ["."], action: "Step 1 frame forward" },
  { keys: ["←", "→"], action: "Seek 5 seconds backward / forward" },
  { keys: ["M"], action: "Mute / Unmute audio" },
];

export function ShortcutModal({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 id="shortcuts-title" className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Trimmer Keyboard Shortcuts
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="rounded-lg p-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <ul className="space-y-2.5">
          {SHORTCUTS.map((s) => (
            <li
              key={s.action}
              className="flex items-center justify-between text-sm text-zinc-700 dark:text-zinc-300"
            >
              <span>{s.action}</span>
              <span className="flex items-center gap-1.5">
                {s.keys.map((k) => (
                  <kbd
                    key={k}
                    className="rounded-md border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 font-mono text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                  >
                    {k}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

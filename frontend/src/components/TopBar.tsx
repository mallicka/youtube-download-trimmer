import {
  Download,
  Scissors,
  Clock,
  Settings,
  Keyboard,
  Sun,
  Moon,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import { AppIcon } from "./AppIcon";
import type { ToolchainStatus } from "../native/tauriClient";

export type AppTab = "download" | "trimmer" | "history";

interface TopBarProps {
  activeTab: AppTab;
  busy: boolean;
  onSelectTab: (tab: AppTab) => void;
  toolchain: ToolchainStatus | null;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onOpenShortcuts: () => void;
  historyCount: number;
  hasActiveVideo: boolean;
}

export function TopBar({
  activeTab,
  busy,
  onSelectTab,
  toolchain,
  theme,
  onToggleTheme,
  onOpenSettings,
  onOpenShortcuts,
  historyCount,
  hasActiveVideo,
}: TopBarProps) {
  const ready = toolchain?.ready ?? false;

  const navItems: { id: AppTab; label: string; icon: typeof Download; badge?: string }[] = [
    { id: "download", label: "Download", icon: Download },
    { id: "trimmer", label: "Trimmer", icon: Scissors, badge: hasActiveVideo ? "Loaded" : undefined },
    { id: "history", label: "History", icon: Clock, badge: historyCount > 0 ? String(historyCount) : undefined },
  ];

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-zinc-200/80 dark:border-zinc-800/90 bg-white/90 dark:bg-zinc-950/90 backdrop-blur-md px-5 py-3">
      <div className="flex items-center gap-3 min-w-0">
        <AppIcon className="w-8 h-8 shrink-0" />
        <div className="leading-tight truncate">
          <h1 className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            YouTube Download Trimmer
          </h1>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Local yt-dlp &amp; ffmpeg workstation
          </p>
        </div>
      </div>

      <nav
        aria-label="Primary sections"
        className="flex items-center gap-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 p-1 border border-zinc-200/80 dark:border-zinc-800"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              disabled={busy}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? "bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-sm"
                  : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
              {item.badge && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                    active
                      ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                      : "bg-zinc-200/80 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400"
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onOpenSettings}
          title="Configure yt-dlp and ffmpeg paths"
          className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
            ready
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15"
              : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20"
          }`}
        >
          {ready ? (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="hidden sm:inline">
            {ready ? "yt-dlp & ffmpeg ready" : "Configure tools"}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenShortcuts}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
          className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-1.5 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
        >
          <Keyboard className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="Toggle color theme"
          title="Toggle dark/light theme"
          className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-1.5 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
        >
          {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={onOpenSettings}
          aria-label="Settings"
          title="Settings"
          className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-1.5 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}

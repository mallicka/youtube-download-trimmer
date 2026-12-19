import { useEffect, useState } from "react";
import { TopBar, type AppTab } from "./components/TopBar";
import { ShortcutModal } from "./components/ShortcutModal";
import { DownloaderView } from "./features/downloader/DownloaderView";
import { TrimmerView } from "./features/trimmer/TrimmerView";
import { HistoryView } from "./features/history/HistoryView";
import { SettingsModal } from "./features/settings/SettingsModal";
import {
  nativeApi,
  isVideoFile,
  type AppSettings,
  type HistoryItem,
  type JobProgressEvent,
  type MediaResult,
  type PlatformInfo,
  type ToolchainStatus,
} from "./native/tauriClient";

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>("download");
  const [platform, setPlatform] = useState<PlatformInfo | null>(null);
  const [settings, setSettings] = useState<AppSettings>({
    ytdlpPath: null,
    ffmpegPath: null,
    outputDir: null,
    defaultQuality: "1080p",
    trimMode: "fast",
    theme: "dark",
  });
  const [toolchain, setToolchain] = useState<ToolchainStatus | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [activeVideo, setActiveVideo] = useState<MediaResult | null>(null);
  const [activeProgress, setActiveProgress] = useState<JobProgressEvent | null>(null);
  const [opening, setOpening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  useEffect(() => {
    let mounted = true;
    let unlisten: (() => void) | null = null;

    async function boot() {
      const [plat, cfg, tools, hist] = await Promise.all([
        nativeApi.getPlatformInfo(),
        nativeApi.getSettings(),
        nativeApi.detectBinaries(),
        nativeApi.getHistory(),
      ]);
      if (!mounted) return;
      setPlatform(plat);
      setSettings(cfg);
      setToolchain(tools);
      setHistory(hist);
      document.documentElement.classList.toggle("dark", cfg.theme !== "light");
    }

    void boot();
    void nativeApi.onJobProgress((evt) => {
      if (!mounted) return;
      setActiveProgress(evt.status === "running" ? evt : null);
    }).then((fn) => {
      if (mounted) unlisten = fn;
      else fn();
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "?" && !e.metaKey && !e.ctrlKey) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== "INPUT" && tag !== "TEXTAREA") {
          setShortcutsOpen((prev) => !prev);
        }
      }
    };
    window.addEventListener("keydown", onKey);

    return () => {
      mounted = false;
      window.removeEventListener("keydown", onKey);
      if (unlisten) unlisten();
    };
  }, []);

  async function refreshHistory() {
    const hist = await nativeApi.getHistory();
    setHistory(hist);
  }

  async function toggleTheme() {
    const nextTheme: "dark" | "light" = settings.theme === "dark" ? "light" : "dark";
    const next = { ...settings, theme: nextTheme };
    setSettings(next);
    document.documentElement.classList.toggle("dark", nextTheme === "dark");
    await nativeApi.saveSettings(next);
  }

  async function handleChangeOutputDir(dir: string) {
    const next = { ...settings, outputDir: dir };
    setError(null);
    try {
      setToolchain(await nativeApi.saveSettings(next));
      setSettings(next);
    } catch (err) {
      setError(String(err));
    }
  }

  async function handleOpenLocalFile(filePath?: string) {
    setError(null);
    if (busy || opening) return;
    setOpening(true);
    try {
      const path = filePath ?? await nativeApi.pickPath("video");
      if (!path) return;
      setActiveVideo(await nativeApi.inspectVideo(path));
      setActiveTab("trimmer");
    } catch (err) {
      setError(String(err));
    } finally {
      setOpening(false);
    }
  }

  const effectiveOutputDir = settings.outputDir || platform?.defaultOutputDir || "~/Downloads";

  return (
    <div className="min-h-screen flex flex-col bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">
      <TopBar
        activeTab={activeTab}
        busy={busy || opening}
        onSelectTab={(tab) => { setError(null); setActiveTab(tab); }}
        toolchain={toolchain}
        theme={settings.theme}
        onToggleTheme={() => void toggleTheme()}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        historyCount={history.length}
        hasActiveVideo={activeVideo !== null}
      />

      <main className="flex-1 px-5 py-6">
        {error && <p role="alert" className="mx-auto mb-4 max-w-4xl text-sm text-rose-500">{error}</p>}
        {opening && <p role="status" className="text-center text-sm">Opening video…</p>}
        <fieldset disabled={opening} hidden={opening} className="min-w-0">
          {activeTab === "download" && (
            <DownloaderView
              toolchain={toolchain}
              outputDir={effectiveOutputDir}
              onChangeOutputDir={(d) => void handleChangeOutputDir(d)}
              onOpenSettings={() => setSettingsOpen(true)}
              onBusyChange={setBusy}
              activeProgress={activeProgress}
              onDownloadComplete={(res, openInTrimmer) => {
                void refreshHistory();
                if (isVideoFile(res.filePath)) {
                  setActiveVideo(res);
                  if (openInTrimmer) setActiveTab("trimmer");
                }
              }}
              onOpenLocalFile={handleOpenLocalFile}
            />
          )}

          {activeTab === "trimmer" && (
            <TrimmerView
              video={activeVideo}
              shortcutsEnabled={!opening && !settingsOpen && !shortcutsOpen}
              onBusyChange={setBusy}
              activeProgress={activeProgress}
              onExportComplete={() => void refreshHistory()}
              onOpenLocalFile={handleOpenLocalFile}
            />
          )}

          {activeTab === "history" && (
            <HistoryView
              items={history}
              onOpenInTrimmer={(item) => void handleOpenLocalFile(item.filePath)}
              onRemoveItem={async (id) => {
                const updated = await nativeApi.removeHistoryItem(id);
                setHistory(updated);
              }}
              onClearAll={async () => {
                await nativeApi.clearHistory();
                setHistory([]);
              }}
            />
          )}
        </fieldset>
      </main>

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          toolchain={toolchain}
          platform={platform}
          onClose={() => setSettingsOpen(false)}
          onSaved={(next, status) => {
            setSettings(next);
            setToolchain(status);
          }}
        />
      )}

      {shortcutsOpen && <ShortcutModal onClose={() => setShortcutsOpen(false)} />}
    </div>
  );
}

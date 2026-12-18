import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";

export interface PlatformInfo {
  os: string;
  arch: string;
  installCommand: string;
  installLabel: string;
  defaultOutputDir: string;
}

export interface BinaryStatus {
  name: string;
  found: boolean;
  path: string | null;
  version: string | null;
  source: "custom" | "homebrew" | "path" | "system" | "winget" | "scoop" | "chocolatey" | "missing";
  error: string | null;
}

export interface ToolchainStatus {
  ytdlp: BinaryStatus;
  ffmpeg: BinaryStatus;
  ffprobe: BinaryStatus;
  ready: boolean;
}

export interface AppSettings {
  ytdlpPath: string | null;
  ffmpegPath: string | null;
  outputDir: string | null;
  defaultQuality: string;
  trimMode: "fast" | "accurate";
  theme: "dark" | "light";
}

export interface VideoMetadata {
  id: string;
  title: string;
  uploader: string;
  durationSec: number;
  thumbnailUrl: string | null;
  webpageUrl: string;
  availableHeights: number[];
}

export interface MediaResult {
  filePath: string;
  fileSizeBytes: number;
  durationSec: number | null;
  frameRate: number | null;
  title: string;
}

export interface HistoryItem {
  id: string;
  kind: "download" | "trim" | "compress" | "frame";
  title: string;
  filePath: string;
  fileSizeBytes: number;
  durationSec: number | null;
  createdAt: string;
  sourceUrl: string | null;
}

export interface JobProgressEvent {
  jobId: string;
  kind: string;
  status: "running" | "completed" | "cancelled" | "failed";
  percent: number;
  speed: string | null;
  eta: string | null;
  message: string;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

// Browser-preview fixtures so the UI can be inspected and photographed outside Tauri
let mockSettings: AppSettings = {
  ytdlpPath: null,
  ffmpegPath: null,
  outputDir: "/Users/roo/Downloads",
  defaultQuality: "1080p",
  trimMode: "fast",
  theme: "dark",
};

const mockHistory: HistoryItem[] = [
  {
    id: "demo-1",
    kind: "trim",
    title: "Building Fast Local Tools in Rust (trimmed)",
    filePath: "/Users/roo/Downloads/Building Fast Local Tools-trim-00m18s-01m12s.mp4",
    fileSizeBytes: 24_800_000,
    durationSec: 54.0,
    createdAt: new Date(Date.now() - 18 * 60 * 1000).toISOString(),
    sourceUrl: "https://www.youtube.com/watch?v=demo123",
  },
  {
    id: "demo-2",
    kind: "download",
    title: "Building Fast Local Tools in Rust",
    filePath: "/Users/roo/Downloads/Building Fast Local Tools [demo123].mp4",
    fileSizeBytes: 118_400_000,
    durationSec: 412.0,
    createdAt: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
    sourceUrl: "https://www.youtube.com/watch?v=demo123",
  },
  {
    id: "demo-3",
    kind: "frame",
    title: "Architecture Diagram frame",
    filePath: "/Users/roo/Downloads/Architecture-frame-00m42s.png",
    fileSizeBytes: 1_920_000,
    durationSec: null,
    createdAt: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
    sourceUrl: null,
  },
];

export const nativeApi = {
  async getPlatformInfo(): Promise<PlatformInfo> {
    if (!isTauriRuntime()) {
      return {
        os: "macos",
        arch: "aarch64",
        installCommand: "brew install yt-dlp ffmpeg",
        installLabel: "Install with Homebrew",
        defaultOutputDir: "/Users/roo/Downloads",
      };
    }
    return invoke<PlatformInfo>("get_platform_info");
  },

  async getSettings(): Promise<AppSettings> {
    if (!isTauriRuntime()) return { ...mockSettings };
    return invoke<AppSettings>("get_settings");
  },

  async saveSettings(settings: AppSettings): Promise<ToolchainStatus> {
    if (!isTauriRuntime()) {
      mockSettings = { ...settings };
      return this.detectBinaries();
    }
    return invoke<ToolchainStatus>("save_settings", { settings });
  },

  async detectBinaries(): Promise<ToolchainStatus> {
    if (!isTauriRuntime()) {
      return {
        ytdlp: {
          name: "yt-dlp",
          found: true,
          path: mockSettings.ytdlpPath || "/opt/homebrew/bin/yt-dlp",
          version: "2026.11.18",
          source: mockSettings.ytdlpPath ? "custom" : "homebrew",
          error: null,
        },
        ffmpeg: {
          name: "ffmpeg",
          found: true,
          path: mockSettings.ffmpegPath || "/opt/homebrew/bin/ffmpeg",
          version: "ffmpeg version 7.1.1 Copyright (c) 2000-2026 the FFmpeg developers",
          source: mockSettings.ffmpegPath ? "custom" : "homebrew",
          error: null,
        },
        ffprobe: {
          name: "ffprobe",
          found: true,
          path: "/opt/homebrew/bin/ffprobe",
          version: "ffprobe version 7.1.1",
          source: "homebrew",
          error: null,
        },
        ready: true,
      };
    }
    return invoke<ToolchainStatus>("detect_binaries");
  },

  async fetchVideoMetadata(url: string): Promise<VideoMetadata> {
    if (!isTauriRuntime()) {
      return {
        id: "demo123",
        title: "Building Fast Local Desktop Apps with Tauri v2 & Rust",
        uploader: "Systems Craft",
        durationSec: 412,
        thumbnailUrl: null,
        webpageUrl: url,
        availableHeights: [2160, 1440, 1080, 720, 480],
      };
    }
    return invoke<VideoMetadata>("fetch_video_metadata", { url });
  },

  async startDownload(params: {
    jobId: string;
    url: string;
    quality: string;
    outputDir?: string | null;
    titleHint?: string | null;
  }): Promise<MediaResult> {
    if (!isTauriRuntime()) {
      return {
        filePath: "/Users/roo/Downloads/Building Fast Local Desktop Apps [demo123].mp4",
        fileSizeBytes: 84_500_000,
        durationSec: 412,
        frameRate: 30,
        title: params.titleHint || "Building Fast Local Desktop Apps",
      };
    }
    return invoke<MediaResult>("start_download", {
      jobId: params.jobId,
      url: params.url,
      quality: params.quality,
      outputDir: params.outputDir ?? null,
      titleHint: params.titleHint ?? null,
    });
  },

  async startTrim(params: {
    jobId: string;
    inputPath: string;
    startSec: number;
    endSec: number;
    mode: "fast" | "accurate";
    outputDir?: string | null;
  }): Promise<MediaResult> {
    if (!isTauriRuntime()) {
      return {
        filePath: "/Users/roo/Downloads/clip-trimmed.mp4",
        fileSizeBytes: 18_200_000,
        durationSec: params.endSec - params.startSec,
        frameRate: 30,
        title: "Clip (trimmed)",
      };
    }
    return invoke<MediaResult>("start_trim", {
      jobId: params.jobId,
      inputPath: params.inputPath,
      startSec: params.startSec,
      endSec: params.endSec,
      mode: params.mode,
      outputDir: params.outputDir ?? null,
    });
  },

  async startCompress(params: {
    jobId: string;
    inputPath: string;
    crf: number;
    outputDir?: string | null;
  }): Promise<MediaResult> {
    if (!isTauriRuntime()) {
      return {
        filePath: "/Users/roo/Downloads/clip-compressed.mp4",
        fileSizeBytes: 11_400_000,
        durationSec: 54,
        frameRate: 30,
        title: "Clip (compressed)",
      };
    }
    return invoke<MediaResult>("start_compress", {
      jobId: params.jobId,
      inputPath: params.inputPath,
      crf: params.crf,
      outputDir: params.outputDir ?? null,
    });
  },

  async captureFrame(params: {
    inputPath: string;
    timestampSec: number;
    outputDir?: string | null;
  }): Promise<MediaResult> {
    if (!isTauriRuntime()) {
      return {
        filePath: "/Users/roo/Downloads/clip-frame.png",
        fileSizeBytes: 1_450_000,
        durationSec: null,
        frameRate: null,
        title: "Clip frame",
      };
    }
    return invoke<MediaResult>("capture_frame", {
      inputPath: params.inputPath,
      timestampSec: params.timestampSec,
      outputDir: params.outputDir ?? null,
    });
  },

  async cancelJob(jobId: string): Promise<boolean> {
    if (!isTauriRuntime()) return true;
    return invoke<boolean>("cancel_job", { jobId });
  },

  async getHistory(): Promise<HistoryItem[]> {
    if (!isTauriRuntime()) return [...mockHistory];
    return invoke<HistoryItem[]>("get_history");
  },

  async removeHistoryItem(id: string): Promise<HistoryItem[]> {
    if (!isTauriRuntime()) return mockHistory.filter((h) => h.id !== id);
    return invoke<HistoryItem[]>("remove_history_item", { id });
  },

  async clearHistory(): Promise<void> {
    if (!isTauriRuntime()) return;
    return invoke<void>("clear_history");
  },

  async revealFile(path: string): Promise<void> {
    if (!isTauriRuntime()) return;
    return invoke<void>("reveal_file", { path });
  },

  async pickDirectory(title = "Choose output folder"): Promise<string | null> {
    if (!isTauriRuntime()) return "/Users/roo/Downloads";
    const selected = await open({ directory: true, multiple: false, title });
    return typeof selected === "string" ? selected : null;
  },

  async pickFile(title: string, filters?: { name: string; extensions: string[] }[]): Promise<string | null> {
    if (!isTauriRuntime()) return "/opt/homebrew/bin/yt-dlp";
    const selected = await open({ directory: false, multiple: false, title, filters });
    return typeof selected === "string" ? selected : null;
  },

  toPlayableUrl(filePath: string): string {
    if (!isTauriRuntime()) return "";
    return convertFileSrc(filePath);
  },

  async onJobProgress(handler: (event: JobProgressEvent) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) {
      return () => {};
    }
    return listen<JobProgressEvent>("job-progress", (e) => handler(e.payload));
  },
};

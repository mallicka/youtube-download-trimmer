# YouTube Download Trimmer

A native **Tauri v2** desktop application for downloading, frame-accurate trimming, compressing, and capturing stills from YouTube videos locally using your own `yt-dlp` and `ffmpeg` installation.

Originally converted from [aadilmallick/youtube-download-trimmer](https://github.com/aadilmallick/youtube-download-trimmer) into a fast, zero-Docker native desktop app for macOS, Windows, and Linux.

## Highlights

- **Automatic Homebrew & PATH Detection** — Automatically finds `yt-dlp`, `ffmpeg`, and `ffprobe` in `/opt/homebrew/bin`, `/usr/local/bin`, and system `PATH` (even when launched from Finder), shows detected paths & versions, and lets you configure custom binary paths in **Settings**.
- **Metadata Preview & Quality Picker** — Inspect YouTube video title, channel, duration, and available resolutions before downloading (`Best MP4`, `1080p`, `720p`, `Audio M4A`, `Audio MP3`).
- **Interactive Range Trimmer** — Visual In/Out range bar with draggable handles, precise `HH:MM:SS.ms` inputs, frame-by-frame keyboard shortcuts (`Space`, `I`/`[`, `O`/`]`, `,`/`.`), Fast (lossless stream-copy) and Frame-Accurate (H.264 re-encode) modes.
- **Compress & Frame Snapshot** — One-click H.264 compression and PNG frame export directly from the trimmer.
- **Live Progress & Cancellation** — Real-time download/export progress with speed, ETA, and clean subprocess cancellation.
- **Local History & Reveal in Finder** — Persisted export history with one-click reload into Trimmer or Reveal in Finder / Explorer.

## Prerequisites

Install `yt-dlp` and `ffmpeg` locally (or point to existing binaries in the app's Settings):

- **macOS (Homebrew):** `brew install yt-dlp ffmpeg`
- **Windows (WinGet):** `winget install yt-dlp.yt-dlp Gyan.FFmpeg`
- **Linux (apt):** `sudo apt install yt-dlp ffmpeg`

## Local Development

```bash
npm install
npm --prefix frontend install
npm run tauri:dev
```

## Verification & Checks

```bash
npm run check:frontend   # TypeScript typecheck + Vite production build
npm run check:rust       # cargo fmt --check + cargo test
```

## Releases, Signing & Download Page

- **macOS is Apple Silicon based** (`aarch64-apple-darwin`): download the Apple Silicon `.dmg` from the [latest GitHub Release](https://github.com/mallicka/youtube-download-trimmer/releases/latest). Windows x64 and Linux x64 installers are published alongside it.
- Download page: [mallicka.github.io/youtube-download-trimmer](https://mallicka.github.io/youtube-download-trimmer/)

- See [docs/RELEASE.md](docs/RELEASE.md) for GitHub Actions macOS Developer ID signing, Apple notarization secrets, and local signing via `scripts/sign-and-notarize-mac.sh`.
- Download landing page lives in `site/` and deploys to GitHub Pages via `.github/workflows/pages.yml`.

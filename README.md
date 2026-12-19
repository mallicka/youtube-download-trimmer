# YouTube Download Trimmer

A native **Tauri v2** desktop application for downloading, frame-accurate trimming, compressing, and capturing stills from YouTube videos locally using your own `yt-dlp` and `ffmpeg` installation.

Originally converted from [aadilmallick/youtube-download-trimmer](https://github.com/aadilmallick/youtube-download-trimmer) into a fast, zero-Docker native desktop app for macOS, Windows, and Linux.

## Highlights

- **Automatic Homebrew & PATH Detection** — Automatically finds `yt-dlp`, `ffmpeg`, and `ffprobe` in `/opt/homebrew/bin`, `/usr/local/bin`, and system `PATH` (even when launched from Finder), shows detected paths & versions, and lets you configure custom binary paths in **Settings**.
- **Metadata Preview & Quality Picker** — Inspect YouTube video title, channel, duration, and available resolutions before downloading (`Best MP4`, `1080p`, `720p`, `Audio M4A`, `Audio MP3`).
- **Interactive Range Trimmer** — Visual In/Out range bar with draggable handles, precise `HH:MM:SS.ms` inputs, frame-by-frame keyboard shortcuts (`Space`, `I`/`[`, `O`/`]`, `,`/`.`), Fast (lossless stream-copy) and Frame-Accurate (H.264 re-encode) modes.
- **Compression, conversion and snapshots** — Choose MP4 (H.264/AAC) or WebM (VP9/Opus), select Light, Balanced or Strong compression, or save a PNG frame.
- **Live Progress & Cancellation** — Real-time download/export progress with speed, ETA, and clean subprocess cancellation.
- **Local History & Reveal in Finder** — Persisted export history with one-click reload into Trimmer or Reveal in Finder / Explorer.

## Prerequisites

Install `yt-dlp` and `ffmpeg` locally (or point to existing binaries in the app's Settings):

- **macOS (Homebrew):** `brew install yt-dlp ffmpeg`
- **Windows (WinGet):** `winget install yt-dlp.yt-dlp Gyan.FFmpeg`
- **Linux (apt):** `sudo apt install yt-dlp ffmpeg`

## Converting a video

Open a local video or choose **Trim** on a video in History. Under **Convert full video**, pick a format and compression level. Light prioritizes quality, Balanced is the default, and Strong targets smaller files. Final size depends on the source and encoder. Both containers appear on [YouTube’s supported formats list](https://support.google.com/youtube/troubleshooter/2888402?hl=en).

Conversion runs locally through Mediabunny and WebCodecs. The app streams data in chunks and falls back to FFmpeg when the webview cannot process the required tracks. The fallback requires libx264 for MP4, or libvpx-vp9 and libopus for WebM. The completion message identifies the encoder. To convert just a selection, export the trim first and open that clip from History.

The app accepts individual video links and ignores yt-dlp config files and external plugins. Select a local video through the file picker or History to authorize playback. Repeated exports get numbered filenames. Only use custom executables you trust.

## Local Development

Use Node 22.13+ and a recent stable Rust toolchain.

```bash
npm ci
npm --prefix frontend ci
npm run tauri:dev
```

## Verification & Checks

```bash
npm run check:frontend   # TypeScript, timecode tests and production build
npm run check:rust       # cargo fmt --check + cargo test
npm run check:media      # exercise all six FFmpeg presets and verify codecs with ffprobe
```

## Local Apple Silicon installer

After installing dependencies on a Mac, run `npm run build:dmg` or `npm run tauri:build` without arguments. The installer is written to `src-tauri/target/aarch64-apple-darwin/release/bundle/dmg/`. Open the DMG, drag the app to Applications, eject the image, and launch the copy.

The build verifies the read-only mounted image, app signature, arm64 executable and Applications link. Local builds use ad hoc signing by default. Public distribution requires Developer ID signing and notarization.

## Releases, Signing & Download Page

- **macOS is Apple Silicon based** (`aarch64-apple-darwin`): download the Apple Silicon `.dmg` from the [latest GitHub Release](https://github.com/mallicka/youtube-download-trimmer/releases/latest). Windows x64 and Linux x64 installers are published alongside it.
- Download page: [mallicka.github.io/youtube-download-trimmer](https://mallicka.github.io/youtube-download-trimmer/)

- See [docs/RELEASE.md](docs/RELEASE.md) for GitHub Actions macOS Developer ID signing, Apple notarization secrets, and local signing via `scripts/sign-and-notarize-mac.sh`.
- Download landing page lives in `site/` and deploys to GitHub Pages via `.github/workflows/pages.yml`.

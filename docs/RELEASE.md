# Release, Code Signing & Notarization Guide

This repository uses Tauri v2 and GitHub Actions (`.github/workflows/release.yml`) to build installers for:

- **macOS Apple Silicon** (`aarch64-apple-darwin`, `.dmg`) — the macOS build is Apple Silicon only
- **Windows x64** (`x86_64-pc-windows-msvc`, `.msi` / `.exe`)
- **Linux x64** (`x86_64-unknown-linux-gnu`, `.AppImage` / `.deb`)

## Required GitHub Actions Secrets for macOS Signing & Notarization

Add these secrets under **Settings → Secrets and variables → Actions** before tagging a signed macOS release:

| Secret | Description |
| --- | --- |
| `APPLE_CERTIFICATE` | Base64-encoded Developer ID Application `.p12` certificate (`base64 -i certificate.p12 \| pbcopy`) |
| `APPLE_CERTIFICATE_PASSWORD` | Password used when exporting the `.p12` certificate |
| `APPLE_SIGNING_IDENTITY` | Exact identity string, e.g. `Developer ID Application: Abdul Mallick (TEAMID)` |
| `APPLE_ID` | Apple ID email enrolled in the Apple Developer Program |
| `APPLE_PASSWORD` | App-specific password generated at [appleid.apple.com](https://appleid.apple.com) |
| `APPLE_TEAM_ID` | 10-character Apple Developer Team ID |

> If `APPLE_CERTIFICATE` is not yet configured, the release workflow still builds ad hoc signed preview bundles so you can test the pipeline right away.

## Triggering a Release

1. Sync versions across `package.json`, `frontend/package.json`, `src-tauri/Cargo.toml`, and `src-tauri/tauri.conf.json`.
2. Tag and push:
   ```bash
   git tag v1.0.2
   git push origin v1.0.2
   ```
3. GitHub Actions builds all 3 targets (macOS Apple Silicon, Windows x64, Linux x64), signs/notarizes macOS (when secrets are set), collects only real installer bundles (no `linuxdeploy` build helpers), normalizes filenames so they match `SHA256SUMS.txt`, generates `SHA256SUMS.txt`, and publishes a GitHub Release.

## Local Apple Silicon preview

Run `npm ci`, `npm --prefix frontend ci`, and `npm run build:dmg`. The script uses the locked Rust dependencies and stages the app in a temporary folder outside the project. It creates the image with hdiutil, mounts it read-only, checks the resource seal and arm64 architecture, verifies the Applications link, ejects the volume, then prints the SHA-256 digest. No Finder automation is needed.

The default ad hoc signature is intended for testing on the build Mac. For a distribution build, use a Developer ID identity in your local keychain and the script below. CI with a certificate uses Tauri’s native packaging so the temporary signing keychain remains available.

## Local macOS Signing & Notarization

To build, sign, notarize, staple, and verify directly on your Mac:

```bash
export APPLE_SIGNING_IDENTITY="Developer ID Application: Abdul Mallick (TEAMID)"
export APPLE_ID="you@example.com"
export APPLE_PASSWORD="xxxx-xxxx-xxxx-xxxx"
export APPLE_TEAM_ID="YOURTEAMID"
./scripts/sign-and-notarize-mac.sh aarch64-apple-darwin
```

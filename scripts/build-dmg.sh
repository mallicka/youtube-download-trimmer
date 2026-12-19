#!/usr/bin/env bash
# Build without Finder automation, even when another installer is mounted.
set -euo pipefail
cd "$(dirname "$0")/.."
target=aarch64-apple-darwin
name="YouTube Download Trimmer"
version=$(node -p "require('./src-tauri/tauri.conf.json').version")
bundle="$PWD/src-tauri/target/$target/release/bundle"
app="$bundle/macos/$name.app"
image="$bundle/dmg/${name// /-}_${version}_aarch64.dmg"

# A local arm64 preview needs a valid resource seal too. Never replace an
# intended Developer ID signature with an ad hoc signature on failure.
if [[ -z "${APPLE_SIGNING_IDENTITY:-}" ]]; then
  if [[ -n "${APPLE_CERTIFICATE:-}" ]]; then
    echo "Set APPLE_SIGNING_IDENTITY for a certificate build." >&2
    exit 1
  fi
  export APPLE_SIGNING_IDENTITY=-
fi
npm run tauri -- build --ci --target "$target" --bundles app -- --locked
mkdir -p "$bundle/dmg"
# Stage outside synced project folders. File providers can attach Finder
# metadata to app bundles between signing and image creation.
work=$(mktemp -d "${TMPDIR:-/tmp}/ydt-package.XXXXXXXX")
mount="$work/mount"
cleanup() {
  if [[ -d "$mount" ]] && mount | grep -F " on $mount (" >/dev/null; then
    hdiutil detach "$mount" || return 1
  fi
  rm -rf "$work"
}
trap cleanup EXIT
mkdir "$work/stage" "$mount"
ditto --norsrc "$app" "$work/stage/$name.app"
ln -s /Applications "$work/stage/Applications"
hdiutil create -quiet -fs HFS+ -volname "$name" -srcfolder "$work/stage" -format UDZO "$work/installer.dmg"
if [[ "$APPLE_SIGNING_IDENTITY" != "-" ]]; then
  codesign --timestamp --sign "$APPLE_SIGNING_IDENTITY" "$work/installer.dmg"
fi
hdiutil verify -quiet "$work/installer.dmg"
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$work/installer.dmg"
codesign --verify --deep --strict --verbose=2 "$mount/$name.app"
test "$(lipo -archs "$mount/$name.app/Contents/MacOS/youtube-download-trimmer")" = arm64
test "$(readlink "$mount/Applications")" = /Applications
hdiutil detach "$mount"
mv "$work/installer.dmg" "$image"
shasum -a 256 "$image"

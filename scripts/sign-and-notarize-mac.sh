#!/usr/bin/env bash
# Local macOS build, Developer ID code signing, Apple notarization, and stapling script.
# Usage:
#   export APPLE_SIGNING_IDENTITY="Developer ID Application: Your Name (TEAMID)"
#   export APPLE_ID="you@example.com"
#   export APPLE_PASSWORD="xxxx-xxxx-xxxx-xxxx"   # App-specific password
#   export APPLE_TEAM_ID="YOURTEAMID"
#   ./scripts/sign-and-notarize-mac.sh [aarch64-apple-darwin|x86_64-apple-darwin]

set -euo pipefail

TARGET="${1:-aarch64-apple-darwin}"

for var in APPLE_SIGNING_IDENTITY APPLE_ID APPLE_PASSWORD APPLE_TEAM_ID; do
  if [ -z "${!var:-}" ]; then
    echo "Error: environment variable $var must be set." >&2
    exit 1
  fi
done

echo "==> Building signed & notarized Tauri bundle for $TARGET..."
npm --prefix frontend run build
npx tauri build --target "$TARGET"

BUNDLE_DIR="src-tauri/target/$TARGET/release/bundle"
APP_PATH="$(find "$BUNDLE_DIR/macos" -maxdepth 1 -name '*.app' | head -n 1)"
DMG_PATH="$(find "$BUNDLE_DIR/dmg" -maxdepth 1 -name '*.dmg' | head -n 1)"

echo "==> Verifying codesign on $APP_PATH..."
codesign --verify --deep --strict --verbose=2 "$APP_PATH"

if [ -n "$DMG_PATH" ]; then
  echo "==> Submitting $DMG_PATH for Apple notarization..."
  xcrun notarytool submit "$DMG_PATH" \
    --apple-id "$APPLE_ID" \
    --password "$APPLE_PASSWORD" \
    --team-id "$APPLE_TEAM_ID" \
    --wait

  echo "==> Stapling notarization ticket..."
  xcrun stapler staple "$DMG_PATH"
  xcrun stapler validate "$DMG_PATH"

  echo "==> Computing SHA-256 checksum..."
  shasum -a 256 "$DMG_PATH" | tee "$DMG_PATH.sha256"
fi

echo "==> Verifying Gatekeeper assessment..."
spctl --assess --type execute --verbose=2 "$APP_PATH"
echo "Done! Signed, notarized, and stapled bundle ready."

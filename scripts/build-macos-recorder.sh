#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PACKAGE_DIR="$ROOT_DIR/native/macos-recorder"
OUTPUT_DIR="$ROOT_DIR/resources/native/darwin"
OUTPUT_BIN="$OUTPUT_DIR/maeknote-recorder"
APP_DIR="$OUTPUT_DIR/MaekNoteRecorder.app"
APP_CONTENTS="$APP_DIR/Contents"
APP_MACOS="$APP_CONTENTS/MacOS"
APP_BIN="$APP_MACOS/maeknote-recorder"
APP_PLIST="$APP_CONTENTS/Info.plist"
ENTITLEMENTS="$ROOT_DIR/build/entitlements.recorder.plist"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Skipping macOS recorder helper build on non-Darwin host"
  exit 0
fi

# The recorder captures audio in its own process, so macOS attributes microphone
# and system-audio permission to this bundle. Keeping the signing identity
# stable is what keeps a granted permission from being reset on every rebuild.
resolve_identity() {
  if [[ -n "${MAEKNOTE_CODESIGN_IDENTITY:-}" ]]; then
    printf '%s' "$MAEKNOTE_CODESIGN_IDENTITY"
    return
  fi
  if [[ -n "${CSC_NAME:-}" ]]; then
    printf '%s' "$CSC_NAME"
    return
  fi
  local found
  found="$(security find-identity -v -p codesigning 2>/dev/null \
    | grep 'Developer ID Application' \
    | head -n 1 \
    | sed -E 's/.*"(.*)".*/\1/')"
  printf '%s' "$found"
}

swift build -c release --package-path "$PACKAGE_DIR"
mkdir -p "$OUTPUT_DIR" "$APP_MACOS"
cp "$PACKAGE_DIR/.build/release/maeknote-recorder" "$OUTPUT_BIN"
chmod 755 "$OUTPUT_BIN"

rm -rf "$APP_DIR"
mkdir -p "$APP_MACOS"
cp "$OUTPUT_BIN" "$APP_BIN"
cp "$PACKAGE_DIR/Info.plist" "$APP_PLIST"
chmod 755 "$APP_BIN"

IDENTITY="$(resolve_identity)"
if [[ -z "$IDENTITY" ]]; then
  echo "WARNING: no Developer ID Application identity found; signing the recorder ad-hoc." >&2
  echo "WARNING: macOS will reset its microphone permission on every rebuild." >&2
  echo "WARNING: set MAEKNOTE_CODESIGN_IDENTITY to a stable identity to avoid this." >&2
  codesign --force --options runtime --entitlements "$ENTITLEMENTS" --sign - "$APP_DIR"
else
  echo "Signing recorder with identity: $IDENTITY"
  codesign --force --options runtime --timestamp \
    --entitlements "$ENTITLEMENTS" --sign "$IDENTITY" "$APP_DIR"
fi

codesign --verify --strict --verbose=1 "$APP_DIR" >/dev/null

echo "Built $OUTPUT_BIN"
echo "Built $APP_DIR"

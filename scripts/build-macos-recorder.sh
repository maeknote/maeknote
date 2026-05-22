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

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Skipping macOS recorder helper build on non-Darwin host"
  exit 0
fi

swift build -c release --package-path "$PACKAGE_DIR"
mkdir -p "$OUTPUT_DIR"
cp "$PACKAGE_DIR/.build/release/maeknote-recorder" "$OUTPUT_BIN"
chmod 755 "$OUTPUT_BIN"

rm -rf "$APP_DIR"
mkdir -p "$APP_MACOS"
cp "$PACKAGE_DIR/.build/release/maeknote-recorder" "$APP_BIN"
cp "$PACKAGE_DIR/Info.plist" "$APP_PLIST"
chmod 755 "$APP_BIN"

codesign --force --sign - "$APP_DIR" >/dev/null 2>&1 || true

echo "Built $OUTPUT_BIN"
echo "Built $APP_DIR"

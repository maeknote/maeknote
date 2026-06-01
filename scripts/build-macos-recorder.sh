#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PACKAGE_DIR="$ROOT_DIR/native/macos-recorder"
OUTPUT_DIR="$ROOT_DIR/resources/native/darwin"
OUTPUT_BIN="$OUTPUT_DIR/maeknote-recorder"
APP_DIR="$OUTPUT_DIR/MaekNoteRecorder.app"
APP_CONTENTS="$APP_DIR/Contents"
APP_MACOS="$APP_CONTENTS/MacOS"
APP_XPC_SERVICES="$APP_CONTENTS/XPCServices"
APP_BIN="$APP_MACOS/maeknote-recorder"
APP_PLIST="$APP_CONTENTS/Info.plist"
SERVICE_DIR="$APP_XPC_SERVICES/MaekNoteRecordingService.xpc"
SERVICE_CONTENTS="$SERVICE_DIR/Contents"
SERVICE_MACOS="$SERVICE_CONTENTS/MacOS"
SERVICE_BIN="$SERVICE_MACOS/MaekNoteRecordingService"
SERVICE_PLIST="$SERVICE_CONTENTS/Info.plist"
BRIDGE_BIN="$APP_MACOS/maeknote-recorder"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Skipping macOS recorder helper build on non-Darwin host"
  exit 0
fi

swift build -c release --package-path "$PACKAGE_DIR"
mkdir -p "$OUTPUT_DIR"
cp "$PACKAGE_DIR/.build/release/maeknote-recorder" "$OUTPUT_BIN"
chmod 755 "$OUTPUT_BIN"

swiftc \
  "$PACKAGE_DIR/Sources/RecorderCore.swift" \
  "$PACKAGE_DIR/XPCShared/XPCProtocol.swift" \
  "$PACKAGE_DIR/Service/ServiceMain.swift" \
  -framework AVFoundation \
  -framework CoreAudio \
  -o "$OUTPUT_DIR/MaekNoteRecordingService"

swiftc \
  "$PACKAGE_DIR/XPCShared/XPCProtocol.swift" \
  "$PACKAGE_DIR/Bridge/BridgeMain.swift" \
  -o "$OUTPUT_DIR/maeknote-recorder-bridge"

rm -rf "$APP_DIR"
mkdir -p "$APP_MACOS" "$SERVICE_MACOS"
cp "$OUTPUT_DIR/maeknote-recorder-bridge" "$BRIDGE_BIN"
cp "$PACKAGE_DIR/Info.plist" "$APP_PLIST"
cat > "$SERVICE_PLIST" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"
  "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key>
  <string>com.maeknote.app.recording-service</string>
  <key>CFBundleName</key>
  <string>Maek Note Recording Service</string>
  <key>CFBundleExecutable</key>
  <string>MaekNoteRecordingService</string>
  <key>CFBundlePackageType</key>
  <string>XPC!</string>
  <key>NSMicrophoneUsageDescription</key>
  <string>Maek Note needs microphone access to record meeting audio into your local meeting note folder.</string>
  <key>NSAudioCaptureUsageDescription</key>
  <string>Maek Note needs system audio access to record calls, lectures, and shared audio into your local meeting note folder.</string>
  <key>XPCService</key>
  <dict>
    <key>ServiceType</key>
    <string>Application</string>
  </dict>
</dict>
</plist>
PLIST
cp "$OUTPUT_DIR/MaekNoteRecordingService" "$SERVICE_BIN"
chmod 755 "$BRIDGE_BIN" "$SERVICE_BIN"

codesign --force --sign - "$SERVICE_DIR" >/dev/null 2>&1 || true
codesign --force --sign - "$APP_DIR" >/dev/null 2>&1 || true

echo "Built $OUTPUT_BIN"
echo "Built $APP_DIR"

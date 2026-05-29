#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ARCH="$(uname -m)"
TARGET_ARCH="darwin-${ARCH}"
WHISPER_PREFIX="${WHISPER_CPP_PREFIX:-$(brew --prefix whisper-cpp 2>/dev/null || true)}"
GGML_PREFIX="${GGML_PREFIX:-$(brew --prefix ggml 2>/dev/null || true)}"
LIBOMP_PREFIX="${LIBOMP_PREFIX:-$(brew --prefix libomp 2>/dev/null || true)}"
TARGET_DIR="${ROOT_DIR}/resources/meeting-notes/whisper.cpp/${TARGET_ARCH}"
BIN_DIR="${TARGET_DIR}/bin"
LIB_DIR="${TARGET_DIR}/lib"
LIBEXEC_DIR="${TARGET_DIR}/libexec"
FFMPEG_SOURCE="${FFMPEG_STATIC_PATH:-${ROOT_DIR}/node_modules/ffmpeg-static/ffmpeg}"
FFMPEG_TARGET_DIR="${ROOT_DIR}/resources/meeting-notes/ffmpeg/${TARGET_ARCH}"

if [[ -z "${WHISPER_PREFIX}" || ! -x "${WHISPER_PREFIX}/bin/whisper-cli" ]]; then
  echo "Missing whisper-cli. Install whisper-cpp for release preparation or set WHISPER_CPP_PREFIX." >&2
  exit 1
fi

if [[ -z "${GGML_PREFIX}" || ! -f "${GGML_PREFIX}/lib/libggml.0.dylib" ]]; then
  echo "Missing ggml dylibs. Install ggml for release preparation or set GGML_PREFIX." >&2
  exit 1
fi

if [[ -z "${LIBOMP_PREFIX}" || ! -f "${LIBOMP_PREFIX}/lib/libomp.dylib" ]]; then
  echo "Missing libomp dylib. Install libomp for release preparation or set LIBOMP_PREFIX." >&2
  exit 1
fi

mkdir -p "${BIN_DIR}" "${LIB_DIR}" "${LIBEXEC_DIR}"
chmod -R u+w "${TARGET_DIR}" 2>/dev/null || true
cp "${WHISPER_PREFIX}/bin/whisper-cli" "${BIN_DIR}/whisper-cli"
cp "${WHISPER_PREFIX}/lib/libwhisper.1.dylib" "${LIB_DIR}/libwhisper.1.dylib"
cp "${GGML_PREFIX}/lib/libggml.0.dylib" "${LIB_DIR}/libggml.0.dylib"
cp "${GGML_PREFIX}/lib/libggml-base.0.dylib" "${LIB_DIR}/libggml-base.0.dylib"
cp "${LIBOMP_PREFIX}/lib/libomp.dylib" "${LIB_DIR}/libomp.dylib"
cp "${GGML_PREFIX}/libexec"/libggml-* "${LIBEXEC_DIR}/"
chmod u+rw,go+r "${LIB_DIR}"/*.dylib "${LIBEXEC_DIR}"/libggml-*
chmod u+rwx,go+rx "${BIN_DIR}/whisper-cli"

install_name_tool -add_rpath "@executable_path/../lib" "${BIN_DIR}/whisper-cli" 2>/dev/null || true
install_name_tool -change "${WHISPER_PREFIX}/lib/libwhisper.1.dylib" "@rpath/libwhisper.1.dylib" "${BIN_DIR}/whisper-cli" 2>/dev/null || true
install_name_tool -change "/opt/homebrew/opt/ggml/lib/libggml.0.dylib" "@rpath/libggml.0.dylib" "${BIN_DIR}/whisper-cli" 2>/dev/null || true
install_name_tool -change "/opt/homebrew/opt/ggml/lib/libggml-base.0.dylib" "@rpath/libggml-base.0.dylib" "${BIN_DIR}/whisper-cli" 2>/dev/null || true

install_name_tool -id "@rpath/libwhisper.1.dylib" "${LIB_DIR}/libwhisper.1.dylib"
install_name_tool -add_rpath "@loader_path" "${LIB_DIR}/libwhisper.1.dylib" 2>/dev/null || true
install_name_tool -change "/opt/homebrew/opt/ggml/lib/libggml.0.dylib" "@rpath/libggml.0.dylib" "${LIB_DIR}/libwhisper.1.dylib" 2>/dev/null || true
install_name_tool -change "/opt/homebrew/opt/ggml/lib/libggml-base.0.dylib" "@rpath/libggml-base.0.dylib" "${LIB_DIR}/libwhisper.1.dylib" 2>/dev/null || true

install_name_tool -id "@rpath/libggml.0.dylib" "${LIB_DIR}/libggml.0.dylib"
install_name_tool -add_rpath "@loader_path" "${LIB_DIR}/libggml.0.dylib" 2>/dev/null || true
install_name_tool -change "/opt/homebrew/opt/ggml/lib/libggml-base.0.dylib" "@rpath/libggml-base.0.dylib" "${LIB_DIR}/libggml.0.dylib" 2>/dev/null || true

install_name_tool -id "@rpath/libggml-base.0.dylib" "${LIB_DIR}/libggml-base.0.dylib"

install_name_tool -id "@rpath/libomp.dylib" "${LIB_DIR}/libomp.dylib"

for backend in "${LIBEXEC_DIR}"/libggml-*; do
  install_name_tool -add_rpath "@loader_path/../lib" "${backend}" 2>/dev/null || true
  install_name_tool -change "/opt/homebrew/opt/ggml/lib/libggml-base.0.dylib" "@rpath/libggml-base.0.dylib" "${backend}" 2>/dev/null || true
  install_name_tool -change "${GGML_PREFIX}/lib/libggml-base.0.dylib" "@rpath/libggml-base.0.dylib" "${backend}" 2>/dev/null || true
  install_name_tool -change "/opt/homebrew/opt/libomp/lib/libomp.dylib" "@rpath/libomp.dylib" "${backend}" 2>/dev/null || true
  install_name_tool -change "${LIBOMP_PREFIX}/lib/libomp.dylib" "@rpath/libomp.dylib" "${backend}" 2>/dev/null || true
done

codesign --force --sign - "${BIN_DIR}/whisper-cli" "${LIB_DIR}"/*.dylib "${LIBEXEC_DIR}"/libggml-* >/dev/null 2>&1 || true
chmod u+rw,go+r "${LIB_DIR}"/*.dylib "${LIBEXEC_DIR}"/libggml-*
chmod u+rwx,go+rx "${BIN_DIR}/whisper-cli"
xattr -cr "${TARGET_DIR}" 2>/dev/null || true

if [[ -x "${FFMPEG_SOURCE}" ]]; then
  mkdir -p "${FFMPEG_TARGET_DIR}"
  cp "${FFMPEG_SOURCE}" "${FFMPEG_TARGET_DIR}/ffmpeg"
  chmod u+rwx,go+rx "${FFMPEG_TARGET_DIR}/ffmpeg"
  codesign --force --sign - "${FFMPEG_TARGET_DIR}/ffmpeg" >/dev/null 2>&1 || true
  chmod u+rwx,go+rx "${FFMPEG_TARGET_DIR}/ffmpeg"
  xattr -cr "${FFMPEG_TARGET_DIR}" 2>/dev/null || true
  echo "Prepared ffmpeg runtime at ${FFMPEG_TARGET_DIR}/ffmpeg"
else
  echo "Missing ffmpeg-static binary at ${FFMPEG_SOURCE}. Run npm install before release preparation or set FFMPEG_STATIC_PATH." >&2
  exit 1
fi

echo "Prepared whisper.cpp runtime at ${TARGET_DIR}"
echo "Note: ggml model files are prepared separately."

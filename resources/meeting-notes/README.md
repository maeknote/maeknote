# Meeting Notes Native STT Resources

This directory is copied to packaged app resources as `meeting-notes/`.

Expected packaged layout:

```text
meeting-notes/
├── whisper.cpp/<platform-arch>/whisper-cli
├── whisper.cpp/<platform-arch>/bin/whisper-cli
├── ffmpeg/<platform-arch>/ffmpeg
├── ffmpeg/<platform-arch>/bin/ffmpeg
└── models/ggml-small.bin            # development-only ignored local model
```

Development overrides:

- `MAEKNOTE_WHISPER_CPP_CLI=/path/to/whisper-cli`
- `MAEKNOTE_WHISPER_CPP_MODEL_DIR=/path/to/ggml-models`
- `MAEKNOTE_FFMPEG_PATH=/path/to/ffmpeg`

Darwin release preparation:

```bash
npm run native:whisper:prepare:mac
```

This prepares the `whisper-cli` bundle from a local release-prep toolchain and copies the
`ffmpeg-static` binary into `resources/meeting-notes/ffmpeg/<platform-arch>/`. Model files are
downloaded by users into Electron `userData` and are sha256-verified against the model release
manifest before use.

Large native binaries and model files are intentionally not committed here. `ggml-*.bin` files in
`resources/meeting-notes/models/` are ignored for development smoke tests and are excluded from
Electron Builder packaging.

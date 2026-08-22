# Meeting Notes Feature

> Optional local-first meeting note extension powered by user-downloaded Whisper models

---

## Status

Audio capture foundation in progress. The first implementation stage covers meeting-folder
creation, audio import, microphone recording, system-audio capture attempts, and pre-transcription
metadata. Recording controls expose the recorder helper's microphone permission before capture and
block the start of a microphone recording until it is granted. System audio permission cannot be
queried on macOS, so it is reported from what the recorder observes while capturing, with a shortcut
to the system privacy settings location.
Whisper/model execution remains behind an explicit manual Transcribe action. Product
transcription is implemented behind the Meeting Notes engine boundary with a local `whisper.cpp`
CLI runtime, so the renderer and IPC flow stay independent from the native STT implementation.

---

## Design Goal

Meeting Notes must behave like an optional extension, not a core dependency of the app.
Users should be able to keep using Maek Note without installing the model, enabling the feature,
or loading any transcription runtime.

The implementation should optimize for merge safety with the main app branch:

- Keep feature logic in new meeting-notes folders.
- Keep existing files limited to imports, registration calls, and small UI entry points.
- Avoid adding Whisper, audio, model download, or transcription logic to shared app modules.
- Make the feature removable by deleting the meeting-notes folders and removing thin wiring.

---

## Folder Ownership

### Shared IPC Contracts

```
src/shared/meeting-notes/
├── constants.ts       # Meeting Notes IPC channel names
├── types.ts           # Request/result/event contracts
└── index.ts           # Public shared exports
```

Use this folder for Meeting Notes contracts only. Do not add large Meeting Notes type blocks
directly to `src/shared/types.ts` unless compatibility requires it; prefer re-export wiring.

### Main Process Extension

```
src/main/extensions/meeting-notes/
├── index.ts
├── registerHandlers.ts
├── model/
│   ├── modelManager.ts
│   ├── modelManifest.ts
│   ├── downloadModel.ts
│   └── verifyModel.ts
├── transcription/
│   ├── transcriptionService.ts
│   ├── transcriptionJobs.ts
│   └── transcriptFormatter.ts
├── recording/
│   ├── recordingService.ts
│   └── audioCapture.ts
├── storage/
│   ├── meetingNoteStore.ts
│   ├── meetingSessionDb.ts
│   └── meetingFileWriter.ts
└── engines/
    ├── types.ts
    ├── whisperCppEngine.ts
    └── whisperProcess.ts
```

This folder owns all non-UI behavior:

- Whisper model download, verification, deletion, and status checks
- Sidecar process management
- Transcription job lifecycle and cancellation
- Recording lifecycle
- Meeting session persistence
- Markdown meeting note generation

`src/main/index.ts` should only import and call a registration function, for example:

```ts
import { registerMeetingNotesHandlers } from './extensions/meeting-notes'

registerMeetingNotesHandlers({ store })
```

### Renderer Feature

```
src/renderer/features/meeting-notes/
├── index.ts
├── components/
│   ├── MeetingNotesPanel.tsx
│   ├── ModelDownloadCard.tsx
│   ├── RecordingControls.tsx
│   ├── TranscriptView.tsx
│   └── MeetingNoteSaveDialog.tsx
├── hooks/
│   ├── useMeetingNotesStatus.ts
│   ├── useModelDownload.ts
│   ├── useRecording.ts
│   └── useTranscription.ts
├── stores/
│   └── meetingNotesStore.ts
└── utils/
    ├── formatTranscript.ts
    └── meetingNoteTemplate.ts
```

This folder owns presentation state and Meeting Notes UI only. It must not spawn processes,
download models directly, access model files directly, or perform filesystem writes outside
the preload API.

---

## Allowed Changes To Existing Files

Existing files should receive only small integration changes.

| File                                                           | Allowed change                                |
| -------------------------------------------------------------- | --------------------------------------------- |
| `src/shared/constants.ts`                                      | Re-export or mount Meeting Notes channels     |
| `src/shared/types.ts`                                          | Re-export Meeting Notes contracts when needed |
| `src/preload/index.ts`                                         | Attach a grouped `meetingNotes` API           |
| `src/preload/index.d.ts`                                       | Add the `meetingNotes` API type               |
| `src/main/index.ts`                                            | Call `registerMeetingNotesHandlers()`         |
| `src/renderer/features/settings/*`                             | Add extension enable/download controls        |
| `src/renderer/layouts/MainLayout.tsx` or right-panel container | Add a thin Meeting Notes entry point          |

Do not place feature implementation in these files. If an integration starts growing beyond
simple wiring, move it into a Meeting Notes module and import it.

---

## Merge Safety Rules

1. Prefer new files under `src/main/extensions/meeting-notes/`,
   `src/renderer/features/meeting-notes/`, and `src/shared/meeting-notes/`.
2. Existing app files may only contain imports, exports, registration calls, or narrow view mounting.
3. IPC channel names and payload types should be namespaced under `meetingNotes`.
4. Settings should store extension state under a nested extension key, such as
   `appSettings.extensions.meetingNotes`, instead of scattering top-level settings.
5. The feature must have a disabled state that avoids loading the Whisper runtime.
6. The app must still start, edit notes, browse files, and use chat when the model is missing.
7. Model files, audio files, and session artifacts must live in extension-owned storage paths.
8. Keep PRs staged by boundary: scaffold, model manager, transcription service, renderer UI,
   note saving, then polish.

---

## Storage Boundaries

Model files should be resolved from extension-owned Meeting Notes paths. The packaged native
runtime expects resources under the copied app resource folder, while development can override
locations with environment variables.

Packaged resource layout:

```
<app-resources>/meeting-notes/
├── whisper.cpp/<platform-arch>/whisper-cli
├── whisper.cpp/<platform-arch>/bin/whisper-cli
├── ffmpeg/<platform-arch>/ffmpeg
├── ffmpeg/<platform-arch>/bin/ffmpeg
└── models/ggml-small.bin
```

Development overrides:

```
MAEKNOTE_WHISPER_CPP_CLI=/path/to/whisper-cli
MAEKNOTE_WHISPER_CPP_MODEL_DIR=/path/to/ggml-models
MAEKNOTE_FFMPEG_PATH=/path/to/ffmpeg
```

Downloaded user-managed models can also live in the app user-data directory under an
extension-owned path when model management is added:

```
<app-user-data>/extensions/meeting-notes/models/
```

Workspace-specific artifacts should live under `.maek/extensions/meeting-notes/`:

```
<workspace>/.maek/extensions/meeting-notes/
├── sessions.sqlite
├── audio/
└── transcripts/
```

User-visible meeting notes should be normal Markdown files in the workspace, for example:

```
<workspace>/Meetings/2026-05-06 Product Sync.md
```

This keeps Markdown as the user-facing source of truth while allowing the extension to manage
internal job state independently.

For the pre-transcription capture stage, each meeting folder also stores user-visible audio files
directly beside `note.md`:

```
<workspace>/Meetings/2026-05-06 Product Sync/
├── note.md
├── recording.webm
├── recording-imported.mp3
└── artifacts/
    └── transcript.raw.json
```

`artifacts/transcript.raw.json` may contain audio metadata and an empty `segments` array before
transcription. It must not imply that STT has run.

---

## Audio Capture Boundary

The capture layer is deliberately split from transcription:

- Import copies the chosen audio file into the meeting folder and marks it ready for a future
  manual transcription action.
- Recording uses the bundled `MaekNoteRecorder.app`. That one process both asks for permission
  and captures audio, so macOS attributes every grant to a single TCC subject. Splitting capture
  into a helper XPC service is what previously made the granted permission and the recording
  process disagree.
- Microphone capture uses AVFoundation inside the recorder process.
- System audio capture uses CoreAudio process taps inside the recorder process and must fail with
  a clear user-facing error if the selected platform does not expose a usable audio tap.
- Recording windows use a dedicated Electron session partition for UI isolation; native capture
  permission is owned by the recorder app.
- Microphone plus system audio are summed into one timeline by `AudioMixer`. Each source writes
  into a shared ring buffer at its own cursor and the file only advances past frames every live
  source has contributed to, so the two clocks land on the same output frames.
- No Whisper runtime, transcript generation, diarization, or summary step may run during import or
  recording.
- Transcription starts only when the user presses Transcribe after an audio file has been saved or
  imported.
- The saved duration comes from the frames actually written, not from the wall clock. Capture
  devices take up to a second to spin up, and transcript timestamps are relative to the file.

## Permission Boundary

macOS treats the recorder helper, not the Electron app, as the process that opens the microphone.
Three rules follow from that:

1. Never call `systemPreferences.askForMediaAccess`. It prompts for `com.maeknote.app` while
   `com.maeknote.app.recorder` is the bundle that records, so the grant lands on the wrong subject.
   Microphone status and requests both go through the recorder helper.
2. Status reads run the signed helper binary directly and are serialized and cached
   (`NATIVE_PERMISSION_STATUS_CACHE_MS`). Permission requests go through `open` so LaunchServices
   attributes the prompt to Maek Note Recorder. Two overlapping `open` calls on one bundle make
   LaunchServices activate the running instance and drop the new arguments, which is why every
   recorder command is queued.
3. `com.apple.security.device.audio-input` must stay in `build/entitlements.mac.plist`. The app is
   signed with Hardened Runtime, and without that entitlement microphone access is denied no matter
   what TCC says. `scripts/build-macos-recorder.sh` signs the helper with the same entitlement and
   with a stable Developer ID identity; an ad-hoc signature changes cdhash on every rebuild and
   silently resets the granted permission.

System audio is different: CoreAudio process taps are gated on the Audio Capture TCC service, which
has no public status API, and `AudioHardwareCreateProcessTap` returns success and then delivers
silence when unauthorized. So system audio permission is never reported up front
(`MeetingRecordingPermissions.systemAudio` stays `unknown`). Instead the recorder counts frames and
reports what it observes:

| Condition                               | Event                      | Behavior                                                                  |
| --------------------------------------- | -------------------------- | ------------------------------------------------------------------------- |
| No frames after 3s                      | `system_audio_unavailable` | Fatal for `system`, warning plus mic-only capture for `microphone-system` |
| Frames but all digital silence after 6s | `system_audio_silent`      | Warning; real silence is legitimate                                       |

Both surface in `MeetingRecordingStatus.warnings` with a shortcut to
System Settings > Privacy & Security > Screen & System Audio Recording.

## Transcription UX Boundary

When a local STT model is available, Meeting Notes uses a separate transcription status lifecycle:

- `idle` or `ready` before the user starts transcription.
- `queued` and `transcribing` while the model job is active.
- `completed`, `cancelled`, or `error` as terminal states.

The recording window keeps saved audio evidence visible during transcription states. The meeting note
action bar also shows a transcript state chip so the user can see whether a transcript is missing,
ready to start, running, complete, cancelled, or failed.

The transcription runner writes real local STT segments into `transcript.raw.json` and replaces the
default `No transcript yet.` placeholder in `note.md` when that placeholder is still present. It
does not overwrite custom transcript text.

---

## Engine Boundary

Whisper execution sits behind an engine interface so the app can switch implementation later without
changing UI or IPC contracts. The current product engine is `whisper.cpp` via a one-shot
`whisper-cli` child process.

```ts
interface TranscriptionEngine {
  getStatus(): Promise<EngineStatus>
  transcribe(input: AudioInput, options: TranscriptionOptions): AsyncIterable<TranscriptEvent>
  cancel(jobId: string): Promise<void>
}
```

Renderer code never depends on a specific engine.

## Current Whisper.cpp Runtime

The default transcription service uses `WhisperCppEngine`, which:

- resolves `whisper-cli` from `MAEKNOTE_WHISPER_CPP_CLI` or
  `resources/meeting-notes/whisper.cpp/<platform-arch>/`;
- resolves model files from `MAEKNOTE_WHISPER_CPP_MODEL_DIR`, then app-managed
  `userData/meeting-notes/models/`, then `resources/meeting-notes/models/`;
- maps `small` and `large-v3-turbo` to `ggml-<model>.bin`;
- downloads product models only after explicit user action, verifies sha256 from the release
  manifest, and only then marks the model ready;
- prepares compressed input such as `.m4a` through ffmpeg into 16 kHz mono PCM WAV before calling
  `whisper-cli`;
- defaults to CPU execution for predictable local behavior; acceleration should be enabled only
  after validating the target packaged runtime;
- keeps transcription as the only task; translate is not exposed;
- returns `speaker: null` with a warning when speaker diarization is requested but no separate
  diarization-capable path is configured.

## Model Downloads

Meeting Notes exposes exactly two local transcription models: `Small` and `Large v3 Turbo`.
Downloaded files are stored in Electron `userData/meeting-notes/models/`, never in the workspace and
never in the app install bundle. Development can still use pre-downloaded files from
`MAEKNOTE_WHISPER_CPP_MODEL_DIR` or ignored files under `resources/meeting-notes/models/`.

The default manifest URL is
`https://github.com/maeknote/maeknote-release/releases/download/meeting-notes-models-v1/meeting-notes-models.json`.
Set `MAEKNOTE_MEETING_NOTES_MODEL_MANIFEST_URL` to test a local or staging manifest. Generate a
manifest after placing both model files in a release staging directory:

```bash
npm run meeting-notes:models:manifest -- \
  --model-dir /tmp/meeting-notes-models \
  --base-url https://github.com/maeknote/maeknote-release/releases/download/meeting-notes-models-v1 \
  --out /tmp/meeting-notes-models/meeting-notes-models.json
```

Upload `meeting-notes-models.json`, `ggml-small.bin`, and `ggml-large-v3-turbo.bin` to the
`meeting-notes-models-v1` release only after a human release decision. Do not commit or stage
`ggml-*.bin` files.

## Transcription Smoke Loops

Use the engine smoke as a fast baseline when changing only whisper.cpp invocation:

```bash
./node_modules/.bin/tsc --module commonjs --target es2022 --skipLibCheck --outDir /tmp/maeknote-whisper-cpp-smoke --rootDir . src/main/extensions/meeting-notes/engines/whisperSmokeCli.ts
node /tmp/maeknote-whisper-cpp-smoke/src/main/extensions/meeting-notes/engines/whisperSmokeCli.js --audio "$AUDIO_PATH" --model small --language ko
```

To exercise capture itself, drive the recorder helper directly. It writes newline-delimited JSON
events, so the frame counters in `capture_summary` show whether each source actually delivered
audio:

```bash
RECORDER=resources/native/darwin/MaekNoteRecorder.app/Contents/MacOS/maeknote-recorder
mkdir -p /tmp/maek-rec && : > /tmp/maek-rec/commands.jsonl && : > /tmp/maek-rec/events.jsonl
"$RECORDER" --record-folder /tmp/maek-rec --source microphone-system --format m4a \
  --event-log /tmp/maek-rec/events.jsonl --command-file /tmp/maek-rec/commands.jsonl &
sleep 5 && echo '{"type":"stop"}' >> /tmp/maek-rec/commands.jsonl
grep capture_summary /tmp/maek-rec/events.jsonl
```

`writtenFrames` should be close to `max(microphoneFrames, systemFrames)` rather than their sum;
a sum means the sources are being concatenated instead of mixed. Reading the microphone permission
never prompts, so it is safe to run on its own:

```bash
"$RECORDER" --microphone-permission status --event-log /tmp/maek-perm.jsonl
```

## Related Integration Points

| Area       | Integration approach                                                             |
| ---------- | -------------------------------------------------------------------------------- |
| Settings   | Add an Extensions section or page with Meeting Notes enable/model controls       |
| IPC        | Add grouped `window.api.meetingNotes.*` methods                                  |
| Layout     | Mount one panel or entry point that imports from `features/meeting-notes`        |
| Notes      | Save final notes through existing filesystem IPC or extension-owned main service |
| AI summary | Reuse existing chat/provider infrastructure only through an explicit adapter     |

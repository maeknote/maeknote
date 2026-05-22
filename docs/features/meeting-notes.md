# Meeting Notes Feature

> Optional local-first meeting note extension powered by user-downloaded Whisper models

---

## Status

Audio capture foundation in progress. The first implementation stage covers meeting-folder
creation, audio import, microphone recording, system-audio capture attempts, and pre-transcription
metadata. Recording controls expose microphone and screen-recording permission status before capture:
microphone access can be requested from the app when the OS allows it, while screen/system-audio
access opens the fixed system privacy settings location when the OS reports a blocked state.
Whisper/model execution remains behind an explicit manual Transcribe action. Until a real adapter is
connected, the Transcribe action completes the full product flow with prepared local transcript
segments so the UI, artifacts, and meeting note update path can be exercised end to end.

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

Model files should not be bundled with the app. Store downloaded models in the app user-data
directory under an extension-owned path:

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
- Recording uses the recording window's browser media APIs and sends the finished audio blob to
  the main process for local file storage.
- Microphone capture uses `getUserMedia`.
- System audio capture uses display/media capture and must fail with a clear user-facing error if
  the selected source or platform does not expose an audio track.
- Recording windows use a dedicated Electron session partition for media/display-capture permission
  handling so unrelated app windows do not inherit recording permissions.
- Microphone plus system audio mixes available audio tracks into a single recorded artifact when
  both sources are available.
- No Whisper runtime, transcript generation, diarization, or summary step may run during import or
  recording.
- Transcription starts only when the user presses Transcribe after an audio file has been saved or
  imported.

## Transcription UX Boundary

When a local STT model is available, Meeting Notes uses a separate transcription status lifecycle:

- `idle` or `ready` before the user starts transcription.
- `queued` and `transcribing` while the model job is active.
- `completed`, `cancelled`, or `error` as terminal states.

The recording window keeps saved audio evidence visible during transcription states. The meeting note
action bar also shows a transcript state chip so the user can see whether a transcript is missing,
ready to start, running, complete, cancelled, or failed.

The current transcription runner is intentionally deterministic: it writes prepared transcript
segments into `artifacts/transcript.raw.json` and replaces the default `No transcript yet.`
placeholder in `note.md` when that placeholder is still present. It does not overwrite custom
transcript text.

---

## Engine Boundary

Whisper execution should sit behind an engine interface so the app can switch implementation
later without changing UI or IPC contracts.

```ts
interface TranscriptionEngine {
  getStatus(): Promise<EngineStatus>
  transcribe(input: AudioInput, options: TranscriptionOptions): AsyncIterable<TranscriptEvent>
  cancel(jobId: string): Promise<void>
}
```

The first engine should be implemented as a local sidecar adapter, such as `whisperCppEngine.ts`.
Renderer code should never depend on a specific engine.

---

## Related Integration Points

| Area       | Integration approach                                                             |
| ---------- | -------------------------------------------------------------------------------- |
| Settings   | Add an Extensions section or page with Meeting Notes enable/model controls       |
| IPC        | Add grouped `window.api.meetingNotes.*` methods                                  |
| Layout     | Mount one panel or entry point that imports from `features/meeting-notes`        |
| Notes      | Save final notes through existing filesystem IPC or extension-owned main service |
| AI summary | Reuse existing chat/provider infrastructure only through an explicit adapter     |

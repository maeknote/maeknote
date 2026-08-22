export type MeetingRecordingSource = 'microphone' | 'system' | 'microphone-system'
export type MeetingRecordingMode = 'expanded' | 'compact'
export type MeetingRecordingPermissionKind = 'microphone' | 'system-audio'
export type MeetingRecordingPermissionStatus =
  | 'not-determined'
  | 'granted'
  | 'denied'
  | 'restricted'
  | 'unknown'
export type MeetingRecordingState =
  | 'idle'
  | 'imported'
  | 'recording'
  | 'paused'
  | 'stopped'
  | 'error'
export type MeetingTranscriptionState =
  | 'idle'
  | 'ready'
  | 'queued'
  | 'transcribing'
  | 'completed'
  | 'error'
  | 'cancelled'
export type MeetingRecordingCaptureEngine = 'macos-native' | 'web-mediarecorder' | 'imported'

export interface MeetingRecordingWarning {
  code: string
  message: string
}

export interface MeetingRecordingRequest {
  meetingFolderPath: string
  meetingTitle: string
  recordFolderPath?: string | null
}

export interface MeetingRecordingControlRequest {
  meetingFolderPath: string
  recordFolderPath?: string | null
}

export interface MeetingRecordingStartRequest extends MeetingRecordingControlRequest {
  source: MeetingRecordingSource
}

export interface MeetingRecordingSaveRequest extends MeetingRecordingControlRequest {
  audioData: ArrayBuffer
  mimeType: string
  source: MeetingRecordingSource
  elapsedMs: number
}

export interface MeetingRecordingFailRequest extends MeetingRecordingControlRequest {
  error: string
}

export interface MeetingRecordingWindowModeRequest {
  mode: MeetingRecordingMode
}

export interface MeetingRecordingPermissions {
  microphone: MeetingRecordingPermissionStatus
  /**
   * macOS gates CoreAudio process taps on the Audio Capture TCC service, which
   * has no public status API, so this stays `unknown` on darwin. Whether system
   * audio actually works is reported by the recorder at capture time through
   * `system_audio_unavailable` / `system_audio_silent` warnings.
   */
  systemAudio: MeetingRecordingPermissionStatus
  canRequestMicrophone: boolean
  canOpenSystemSettings: boolean
}

export interface MeetingRecordingPermissionSettingsRequest {
  kind: MeetingRecordingPermissionKind
}

export interface MeetingRecordingPermissionsRequest {
  includeSystemAudio?: boolean
}

export interface MeetingRecordingWindowContext {
  meetingFolderPath: string
  meetingTitle: string
  recordFolderPath: string | null
}

export interface MeetingRecordingStatus {
  meetingFolderPath: string
  meetingTitle: string
  recordFolderPath: string | null
  recordName: string
  state: MeetingRecordingState
  source: MeetingRecordingSource | 'imported' | null
  startedAt: number | null
  pausedAt: number | null
  elapsedMs: number
  recordingPath: string | null
  mimeType: string | null
  readyForTranscription: boolean
  micLevel?: number
  systemLevel?: number
  warnings?: MeetingRecordingWarning[]
  captureEngine?: MeetingRecordingCaptureEngine
  error: string | null
}

export interface MeetingTranscriptionRequest {
  meetingFolderPath: string
  meetingTitle: string
  recordFolderPath?: string | null
  force?: boolean
  options?: MeetingTranscriptionOptions
}

export interface MeetingTranscriptionControlRequest {
  meetingFolderPath: string
  recordFolderPath?: string | null
}

export type MeetingTranscriptionModel = 'small' | 'large-v3-turbo'

export type MeetingTranscriptionResourceProfile = 'low-memory' | 'balanced' | 'accuracy'

export type MeetingModelStatusState =
  | 'missing'
  | 'downloading'
  | 'verifying'
  | 'ready'
  | 'failed'
  | 'cancelled'
  | 'removing'

export type MeetingModelSource = 'env' | 'userData' | 'resource' | null

export interface MeetingModelCatalogItem {
  id: MeetingTranscriptionModel
  label: string
  fileName: string
  approximateSizeBytes: number
  releaseTag: string
  assetName: string
}

export interface MeetingModelManifestItem {
  id: MeetingTranscriptionModel
  fileName: string
  sha256: string
  sizeBytes: number
  downloadUrl: string
}

export interface MeetingModelManifest {
  version: 1
  releaseTag: string
  models: MeetingModelManifestItem[]
}

export interface MeetingModelDownloadProgress {
  receivedBytes: number
  totalBytes: number | null
  percent: number | null
}

export interface MeetingModelStatus {
  id: MeetingTranscriptionModel
  label: string
  fileName: string
  state: MeetingModelStatusState
  source: MeetingModelSource
  path: string | null
  removable: boolean
  approximateSizeBytes: number
  sizeBytes: number | null
  expectedSha256: string | null
  actualSha256: string | null
  progress: MeetingModelDownloadProgress | null
  error: string | null
  updatedAt: number
}

export interface MeetingModelDownloadRequest {
  model: MeetingTranscriptionModel
}

export interface MeetingModelRemoveRequest {
  model: MeetingTranscriptionModel
}

export interface MeetingTranscriptionOptions {
  model?: MeetingTranscriptionModel
  language?: string | null
  resourceProfile?: MeetingTranscriptionResourceProfile
  wordTimestamps?: boolean
  speakerDiarization?: boolean
}

export interface MeetingTranscriptionSegment {
  id: string
  startMs: number
  endMs: number
  speaker: string | null
  text: string
  confidence: number | null
}

export interface MeetingTranscriptionStatus {
  meetingFolderPath: string
  meetingTitle: string
  recordFolderPath: string | null
  state: MeetingTranscriptionState
  modelName: string | null
  progress: number
  startedAt: number | null
  completedAt: number | null
  recordingPath: string | null
  transcriptPath: string | null
  segments: MeetingTranscriptionSegment[]
  options?: MeetingTranscriptionOptions
  warnings?: string[]
  error: string | null
}

export interface MeetingArtifactItem {
  path: string
  name: string
  sizeBytes: number
  updatedAt: number
}

export interface MeetingArtifactSummary {
  records: MeetingRecordSummary[]
  recordings: MeetingArtifactItem[]
  transcripts: MeetingArtifactItem[]
}

export interface MeetingRecordSummary {
  id: string
  folderPath: string
  name: string
  audioPath: string | null
  audioName: string | null
  transcriptPath: string | null
  transcriptName: string | null
  durationMs: number
  source: MeetingRecordingSource | 'imported' | null
  createdAt: number
  updatedAt: number
  transcriptionState: MeetingTranscriptionState | null
}

export interface MeetingRecordNameRequest {
  meetingFolderPath: string
  recordFolderPath: string
  name: string
}

export interface MeetingRecordDeleteRequest {
  meetingFolderPath: string
  recordFolderPath: string
}

export interface MeetingTranscriptTextRequest {
  meetingFolderPath: string
  recordFolderPath: string
}

export interface MeetingRecordingAudioSourceRequest {
  meetingFolderPath: string
  recordingPath: string
}

export interface MeetingRecordingAudioSource {
  bytes: ArrayBuffer
  mime: string | null
  sizeBytes: number
}

export type MeetingNotesResult = { success: true } | { success: false; error: string }

export type GetRecordingWindowContextResult =
  | { success: true; context: MeetingRecordingWindowContext | null }
  | { success: false; error: string }

export type OpenRecordingWindowResult = MeetingNotesResult

export type RecordingPermissionsResult =
  | { success: true; permissions: MeetingRecordingPermissions }
  | { success: false; error: string }

export type ImportAudioResult =
  | { success: true; status: MeetingRecordingStatus }
  | { success: false; error: string; cancelled?: boolean }

export type RecordingStatusResult =
  | { success: true; status: MeetingRecordingStatus }
  | { success: false; error: string }

export type TranscriptionStatusResult =
  | { success: true; status: MeetingTranscriptionStatus }
  | { success: false; error: string }

export type MeetingArtifactSummaryResult =
  | { success: true; summary: MeetingArtifactSummary }
  | { success: false; error: string }

export type MeetingRecordNameResult =
  | { success: true; record: MeetingRecordSummary }
  | { success: false; error: string }

export type MeetingRecordDeleteResult = MeetingNotesResult

export type MeetingTranscriptTextResult =
  | { success: true; text: string }
  | { success: false; error: string }

export type MeetingTranscriptCopyResult = MeetingNotesResult

export type MeetingRecordingAudioSourceResult =
  | { success: true; audio: MeetingRecordingAudioSource }
  | { success: false; error: string }

export type MeetingModelCatalogResult =
  | { success: true; catalog: MeetingModelCatalogItem[] }
  | { success: false; error: string }

export type MeetingModelStatusResult =
  | { success: true; status: MeetingModelStatus }
  | { success: false; error: string }

export type MeetingModelStatusesResult =
  | { success: true; statuses: MeetingModelStatus[] }
  | { success: false; error: string }

export type MeetingModelManifestResult =
  | { success: true; manifest: MeetingModelManifest }
  | { success: false; error: string }

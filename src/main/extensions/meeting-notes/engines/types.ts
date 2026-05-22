import type { MeetingTranscriptionSegment } from '../../../../shared/meeting-notes'

export type WhisperModelName =
  | 'small'
  | 'small.en'
  | 'medium'
  | 'medium.en'
  | 'turbo'
  | 'large-v3-turbo'

export type WhisperTask = 'transcribe' | 'translate'
export type WhisperResourceProfile = 'low-memory' | 'balanced' | 'accuracy'
export type WhisperDevice = 'auto' | 'cpu' | 'cuda' | 'mps'

export interface WhisperTranscriptionOptions {
  model?: WhisperModelName
  language?: string
  task?: WhisperTask
  wordTimestamps?: boolean
  temperature?: number
  beamSize?: number
  bestOf?: number
  conditionOnPreviousText?: boolean
  initialPrompt?: string
  clipTimestamps?: string
  speakerDiarization?: boolean
  resourceProfile?: WhisperResourceProfile
  device?: WhisperDevice
  fp16?: boolean
  threads?: number
  modelDir?: string
  pythonPath?: string
  ffmpegPath?: string
  timeoutMs?: number
}

export interface WhisperTranscriptionInput {
  jobId: string
  audioPath: string
  options?: WhisperTranscriptionOptions
}

export interface WhisperRuntimeMetadata {
  runtime: 'openai-whisper-python'
  model: WhisperModelName
  task: WhisperTask
  language: string | null
  device: WhisperDevice
  resourceProfile: WhisperResourceProfile
  durationMs: number | null
}

export interface WhisperTranscriptionResult {
  text: string
  segments: MeetingTranscriptionSegment[]
  metadata: WhisperRuntimeMetadata
  warnings: string[]
}

export type WhisperTranscriptionErrorCode =
  | 'missing-audio'
  | 'missing-ffmpeg'
  | 'missing-runtime'
  | 'unsupported-model'
  | 'unsupported-option'
  | 'cancelled'
  | 'process-failed'
  | 'invalid-output'
  | 'timeout'

export class WhisperTranscriptionError extends Error {
  readonly code: WhisperTranscriptionErrorCode
  readonly details?: string

  constructor(code: WhisperTranscriptionErrorCode, message: string, details?: string) {
    super(message)
    this.name = 'WhisperTranscriptionError'
    this.code = code
    this.details = details
  }
}

export interface TranscriptionEngine {
  transcribe(input: WhisperTranscriptionInput): Promise<WhisperTranscriptionResult>
  cancel(jobId: string): Promise<void>
}

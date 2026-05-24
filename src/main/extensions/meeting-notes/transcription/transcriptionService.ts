import type {
  MeetingTranscriptionOptions,
  MeetingTranscriptionSegment
} from '../../../../shared/meeting-notes'
import { createWhisperCppEngine } from '../engines/whisperCppEngine'
import type {
  TranscriptionEngine,
  WhisperTranscriptionOptions,
  WhisperTranscriptionResult
} from '../engines/types'
import { meetingNotesModelManager } from '../modelManager'

export interface MeetingAudioTranscriptionInput {
  jobId: string
  audioPath: string
  options?: MeetingTranscriptionOptions
}

export interface MeetingAudioTranscriptionResult {
  modelName: string
  text: string
  segments: MeetingTranscriptionSegment[]
  language: string | null
  warnings: string[]
  durationMs: number | null
}

function normalizeSegments(result: WhisperTranscriptionResult): MeetingTranscriptionSegment[] {
  return result.segments.map((segment, index) => ({
    id: segment.id || `segment-${index + 1}`,
    startMs: segment.startMs,
    endMs: segment.endMs,
    speaker: segment.speaker ?? null,
    text: segment.text,
    confidence: segment.confidence ?? null
  }))
}

function toWhisperOptions(
  options: MeetingTranscriptionOptions | undefined
): WhisperTranscriptionOptions {
  return {
    model: options?.model,
    language: options?.language ?? undefined,
    task: 'transcribe',
    resourceProfile: options?.resourceProfile,
    wordTimestamps: options?.wordTimestamps,
    speakerDiarization: options?.speakerDiarization
  }
}

export class MeetingTranscriptionService {
  constructor(private readonly engine: TranscriptionEngine = createWhisperCppEngine()) {}

  async transcribeAudio(
    input: MeetingAudioTranscriptionInput
  ): Promise<MeetingAudioTranscriptionResult> {
    const userModelDirectory = meetingNotesModelManager.getUserModelDirectory()
    const result = await this.engine.transcribe({
      jobId: input.jobId,
      audioPath: input.audioPath,
      options: {
        model: 'small',
        resourceProfile: 'low-memory',
        modelDirs: [userModelDirectory],
        ffmpegPath: process.env.MAEKNOTE_FFMPEG_PATH,
        ...toWhisperOptions(input.options)
      }
    })

    return {
      modelName: result.metadata.model,
      text: result.text,
      segments: normalizeSegments(result),
      language: result.metadata.language,
      warnings: result.warnings,
      durationMs: result.metadata.durationMs
    }
  }

  async cancel(jobId: string): Promise<void> {
    await this.engine.cancel(jobId)
  }
}

export const meetingTranscriptionService = new MeetingTranscriptionService()

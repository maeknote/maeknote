#!/usr/bin/env node
import { randomUUID } from 'crypto'
import { WhisperCppEngine } from './whisperCppEngine'
import type { WhisperModelName, WhisperTask } from './types'

interface CliOptions {
  audioPath: string
  model?: WhisperModelName
  language?: string
  task?: WhisperTask
  speakerDiarization?: boolean
  ffmpegPath?: string
  cliPath?: string
  modelDir?: string
  clipTimestamps?: string
}

function readOption(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  if (index === -1) return undefined
  return process.argv[index + 1]
}

function hasFlag(name: string): boolean {
  return process.argv.includes(name)
}

function parseCliOptions(): CliOptions {
  const audioPath = readOption('--audio')
  if (!audioPath) {
    throw new Error('Missing required --audio path')
  }

  return {
    audioPath,
    model: readOption('--model') as WhisperModelName | undefined,
    language: readOption('--language'),
    task: readOption('--task') as WhisperTask | undefined,
    speakerDiarization: hasFlag('--speaker-diarization'),
    ffmpegPath: readOption('--ffmpeg'),
    cliPath: readOption('--whisper-cli'),
    modelDir: readOption('--model-dir'),
    clipTimestamps: readOption('--clip-timestamps')
  }
}

async function main(): Promise<void> {
  const cli = parseCliOptions()
  if (cli.cliPath) process.env.MAEKNOTE_WHISPER_CPP_CLI = cli.cliPath
  if (cli.modelDir) process.env.MAEKNOTE_WHISPER_CPP_MODEL_DIR = cli.modelDir

  const engine = new WhisperCppEngine()
  const startedAt = Date.now()
  const result = await engine.transcribe({
    jobId: `smoke-${randomUUID()}`,
    audioPath: cli.audioPath,
    options: {
      model: cli.model ?? 'small',
      language: cli.language,
      task: cli.task ?? 'transcribe',
      speakerDiarization: cli.speakerDiarization,
      ffmpegPath: cli.ffmpegPath,
      clipTimestamps: cli.clipTimestamps,
      resourceProfile: 'low-memory'
    }
  })

  const firstSegment = result.segments[0]
  process.stdout.write(
    `${JSON.stringify(
      {
        ok: true,
        audioPath: cli.audioPath,
        model: result.metadata.model,
        language: result.metadata.language,
        transcriptLength: result.text.length,
        segmentCount: result.segments.length,
        firstExcerpt: result.text.slice(0, 160),
        firstSegment,
        warnings: result.warnings,
        durationMs: Date.now() - startedAt
      },
      null,
      2
    )}\n`
  )
}

void main().catch((error) => {
  process.stderr.write(
    `${JSON.stringify(
      {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        code:
          error && typeof error === 'object' && 'code' in error
            ? (error as { code?: string }).code
            : undefined,
        details:
          error && typeof error === 'object' && 'details' in error
            ? (error as { details?: string }).details
            : undefined
      },
      null,
      2
    )}\n`
  )
  process.exitCode = 1
})

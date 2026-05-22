#!/usr/bin/env node
import { readFile } from 'fs/promises'
import { WhisperCppEngine } from './whisperCppEngine'
import type { WhisperModelName } from './types'

type SampleCaseKind = 'english' | 'korean' | 'multilingual' | 'diarization'

interface SampleCase {
  kind: SampleCaseKind
  audioPath: string
  language?: string
  speakerDiarization?: boolean
}

interface SampleManifest {
  cases: SampleCase[]
}

interface CaseResult {
  kind: SampleCaseKind
  audioPath: string
  ok: boolean
  model: WhisperModelName
  language: string | null
  transcriptLength: number
  segmentCount: number
  firstExcerpt: string
  monotonicTimestamps: boolean
  speakerBehavior: 'null-speakers' | 'speaker-labels' | 'no-segments'
  warnings: string[]
  error?: string
  code?: string
}

function readOption(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  if (index === -1) return undefined
  return process.argv[index + 1]
}

function hasOnlyNullSpeakers(segments: Array<{ speaker: string | null }>): boolean {
  return segments.every((segment) => segment.speaker === null)
}

function hasMonotonicTimestamps(segments: Array<{ startMs: number; endMs: number }>): boolean {
  let lastEnd = 0
  for (const segment of segments) {
    if (segment.startMs < lastEnd || segment.endMs < segment.startMs) return false
    lastEnd = segment.endMs
  }
  return true
}

function getSpeakerBehavior(
  segments: Array<{ speaker: string | null }>
): CaseResult['speakerBehavior'] {
  if (segments.length === 0) return 'no-segments'
  return hasOnlyNullSpeakers(segments) ? 'null-speakers' : 'speaker-labels'
}

async function readManifest(path: string): Promise<SampleManifest> {
  const raw = JSON.parse(await readFile(path, 'utf-8')) as SampleManifest
  if (!Array.isArray(raw.cases) || raw.cases.length === 0) {
    throw new Error('Sample manifest must include at least one case')
  }
  return raw
}

async function runCase(
  engine: WhisperCppEngine,
  sample: SampleCase,
  model: WhisperModelName,
  ffmpegPath?: string
): Promise<CaseResult> {
  try {
    const result = await engine.transcribe({
      jobId: `sample-${sample.kind}-${Date.now()}`,
      audioPath: sample.audioPath,
      options: {
        model,
        language: sample.language,
        speakerDiarization: sample.speakerDiarization ?? sample.kind === 'diarization',
        ffmpegPath,
        resourceProfile: 'low-memory'
      }
    })

    return {
      kind: sample.kind,
      audioPath: sample.audioPath,
      ok: true,
      model,
      language: result.metadata.language,
      transcriptLength: result.text.length,
      segmentCount: result.segments.length,
      firstExcerpt: result.text.slice(0, 160),
      monotonicTimestamps: hasMonotonicTimestamps(result.segments),
      speakerBehavior: getSpeakerBehavior(result.segments),
      warnings: result.warnings
    }
  } catch (error) {
    return {
      kind: sample.kind,
      audioPath: sample.audioPath,
      ok: false,
      model,
      language: null,
      transcriptLength: 0,
      segmentCount: 0,
      firstExcerpt: '',
      monotonicTimestamps: false,
      speakerBehavior: 'no-segments',
      warnings: [],
      error: error instanceof Error ? error.message : String(error),
      code:
        error && typeof error === 'object' && 'code' in error
          ? (error as { code?: string }).code
          : undefined
    }
  }
}

function assertRequiredCases(cases: SampleCase[]): void {
  const kinds = new Set(cases.map((sample) => sample.kind))
  const required: SampleCaseKind[] = ['english', 'korean', 'diarization']
  for (const kind of required) {
    if (!kinds.has(kind)) {
      throw new Error(`Sample manifest is missing required case: ${kind}`)
    }
  }
  if (!kinds.has('multilingual')) {
    const hasEnglishAndKorean = kinds.has('english') && kinds.has('korean')
    if (!hasEnglishAndKorean) {
      throw new Error('Sample manifest needs multilingual coverage')
    }
  }
}

async function main(): Promise<void> {
  const manifestPath = readOption('--manifest')
  if (!manifestPath) {
    throw new Error('Missing required --manifest path')
  }

  const model = (readOption('--model') ?? 'small') as WhisperModelName
  const ffmpegPath = readOption('--ffmpeg')
  const cliPath = readOption('--whisper-cli')
  const modelDir = readOption('--model-dir')
  if (cliPath) process.env.MAEKNOTE_WHISPER_CPP_CLI = cliPath
  if (modelDir) process.env.MAEKNOTE_WHISPER_CPP_MODEL_DIR = modelDir

  const manifest = await readManifest(manifestPath)
  assertRequiredCases(manifest.cases)

  const engine = new WhisperCppEngine()
  const results: CaseResult[] = []
  for (const sample of manifest.cases) {
    results.push(await runCase(engine, sample, model, ffmpegPath))
  }

  const failed = results.filter((result) => !result.ok)
  const invalidTimestamps = results.filter((result) => result.ok && !result.monotonicTimestamps)
  const diarization = results.find((result) => result.kind === 'diarization')
  const diarizationAccepted =
    !diarization ||
    !diarization.ok ||
    diarization.speakerBehavior === 'null-speakers' ||
    diarization.warnings.some((warning) => warning.toLowerCase().includes('diarization'))

  const ok = failed.length === 0 && invalidTimestamps.length === 0 && diarizationAccepted
  process.stdout.write(
    `${JSON.stringify(
      {
        ok,
        model,
        results,
        summary: {
          total: results.length,
          failed: failed.length,
          invalidTimestamps: invalidTimestamps.length,
          diarizationAccepted
        }
      },
      null,
      2
    )}\n`
  )
  process.exitCode = ok ? 0 : 1
}

void main().catch((error) => {
  process.stderr.write(
    `${JSON.stringify(
      {
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      },
      null,
      2
    )}\n`
  )
  process.exitCode = 1
})

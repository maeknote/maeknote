import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { randomUUID } from 'crypto'
import { existsSync } from 'fs'
import { mkdir, stat, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import type { MeetingTranscriptionSegment } from '../../../../shared/meeting-notes'
import {
  WhisperTranscriptionError,
  type TranscriptionEngine,
  type WhisperModelName,
  type WhisperResourceProfile,
  type WhisperTask,
  type WhisperTranscriptionInput,
  type WhisperTranscriptionOptions,
  type WhisperTranscriptionResult
} from './types'
import { WHISPER_PYTHON_RUNNER } from './whisperPythonRunner'

const SUPPORTED_MODELS = new Set<WhisperModelName>([
  'small',
  'small.en',
  'medium',
  'medium.en',
  'turbo',
  'large-v3-turbo'
])
const DEFAULT_FFMPEG_PATHS = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg']

interface RunnerResponse {
  ok: boolean
  text?: string
  language?: string | null
  segments?: MeetingTranscriptionSegment[]
  code?: string
  message?: string
  details?: string
}

interface NormalizedOptions {
  model: WhisperModelName
  task: WhisperTask
  language?: string
  wordTimestamps: boolean
  temperature?: number
  beamSize?: number
  bestOf?: number
  conditionOnPreviousText: boolean
  initialPrompt?: string
  clipTimestamps?: string
  speakerDiarization: boolean
  resourceProfile: WhisperResourceProfile
  device: 'auto' | 'cpu' | 'cuda' | 'mps'
  fp16: boolean
  threads?: number
  modelDir?: string
  pythonPath: string
  ffmpegPath?: string
  timeoutMs: number
}

interface SpawnResult {
  exitCode: number | null
  signal: NodeJS.Signals | null
  stdout: string
  stderr: string
}

function normalizeOptions(options: WhisperTranscriptionOptions = {}): NormalizedOptions {
  const resourceProfile = options.resourceProfile ?? 'low-memory'
  const model = options.model ?? 'small'
  const task = options.task ?? 'transcribe'

  if (!SUPPORTED_MODELS.has(model)) {
    throw new WhisperTranscriptionError('unsupported-model', `Unsupported Whisper model: ${model}`)
  }

  if (task === 'translate' && (model === 'turbo' || model === 'large-v3-turbo')) {
    throw new WhisperTranscriptionError(
      'unsupported-option',
      'Turbo Whisper models are not suitable for translation; use a multilingual non-turbo model'
    )
  }

  return {
    model,
    task,
    language: options.language,
    wordTimestamps: options.wordTimestamps ?? false,
    temperature: options.temperature,
    beamSize: options.beamSize,
    bestOf: options.bestOf,
    conditionOnPreviousText: options.conditionOnPreviousText ?? false,
    initialPrompt: options.initialPrompt,
    clipTimestamps: options.clipTimestamps,
    speakerDiarization: options.speakerDiarization ?? false,
    resourceProfile,
    device: options.device ?? 'auto',
    fp16: options.fp16 ?? false,
    threads: options.threads ?? (resourceProfile === 'low-memory' ? 2 : undefined),
    modelDir: options.modelDir,
    pythonPath: options.pythonPath ?? process.env.MAEKNOTE_WHISPER_PYTHON ?? 'python3',
    ffmpegPath: options.ffmpegPath ?? process.env.MAEKNOTE_FFMPEG_PATH ?? findDefaultFfmpegPath(),
    timeoutMs: options.timeoutMs ?? 1000 * 60 * 60
  }
}

function findDefaultFfmpegPath(): string | undefined {
  return DEFAULT_FFMPEG_PATHS.find((candidate) => existsSync(candidate))
}

function mapErrorCode(code: string | undefined): WhisperTranscriptionError['code'] {
  if (code === 'missing-runtime') return 'missing-runtime'
  if (code === 'cancelled') return 'cancelled'
  return 'process-failed'
}

async function assertReadableAudio(audioPath: string): Promise<void> {
  try {
    const audioStats = await stat(audioPath)
    if (!audioStats.isFile() || audioStats.size === 0) {
      throw new WhisperTranscriptionError(
        'missing-audio',
        'Audio path does not point to a readable non-empty file'
      )
    }
  } catch (error) {
    if (error instanceof WhisperTranscriptionError) throw error
    throw new WhisperTranscriptionError('missing-audio', `Audio file not found: ${audioPath}`)
  }
}

function runProcess(
  command: string,
  args: string[],
  input?: string,
  timeoutMs = 30000,
  env?: NodeJS.ProcessEnv,
  onChild?: (child: ChildProcessWithoutNullStreams) => void
): Promise<SpawnResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'pipe', env })
    onChild?.(child)
    let stdout = ''
    let stderr = ''
    let settled = false

    const timeout = setTimeout(() => {
      if (settled) return
      child.kill('SIGTERM')
      settled = true
      reject(new WhisperTranscriptionError('timeout', `Process timed out: ${command}`))
    }, timeoutMs)

    child.stdout.setEncoding('utf-8')
    child.stderr.setEncoding('utf-8')
    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    child.on('error', (error) => {
      if (settled) return
      clearTimeout(timeout)
      settled = true
      reject(error)
    })
    child.on('close', (exitCode, signal) => {
      if (settled) return
      clearTimeout(timeout)
      settled = true
      resolve({ exitCode, signal, stdout, stderr })
    })

    if (input) child.stdin.end(input)
    else child.stdin.end()
  })
}

function createRunnerEnv(options: NormalizedOptions): NodeJS.ProcessEnv | undefined {
  if (!options.ffmpegPath) return undefined
  return {
    ...process.env,
    PATH: `${dirname(options.ffmpegPath)}:${process.env.PATH ?? ''}`
  }
}

async function assertFfmpegAvailable(ffmpegPath?: string): Promise<void> {
  const command = ffmpegPath ?? 'ffmpeg'
  try {
    const result = await runProcess(command, ['-version'], undefined, 5000)
    if (result.exitCode !== 0) {
      throw new WhisperTranscriptionError(
        'missing-ffmpeg',
        'ffmpeg is required for Whisper audio loading but did not run successfully',
        result.stderr
      )
    }
  } catch (error) {
    if (error instanceof WhisperTranscriptionError) throw error
    throw new WhisperTranscriptionError(
      'missing-ffmpeg',
      ffmpegPath
        ? `ffmpeg is required for Whisper audio loading but was not found at ${ffmpegPath}`
        : 'ffmpeg is required for Whisper audio loading but was not found on PATH',
      error instanceof Error ? error.message : String(error)
    )
  }
}

async function getRunnerPath(): Promise<string> {
  const runnerDir = join(tmpdir(), 'maeknote-whisper')
  const runnerPath = join(runnerDir, 'whisper-python-runner.py')
  await mkdir(runnerDir, { recursive: true })
  await writeFile(runnerPath, WHISPER_PYTHON_RUNNER, 'utf-8')
  return runnerPath
}

function parseRunnerResponse(stdout: string, stderr: string): RunnerResponse {
  try {
    return JSON.parse(stdout) as RunnerResponse
  } catch {
    throw new WhisperTranscriptionError(
      'invalid-output',
      'Whisper runner returned invalid JSON',
      stderr || stdout
    )
  }
}

export class WhisperPythonEngine implements TranscriptionEngine {
  private readonly activeJobs = new Map<string, ChildProcessWithoutNullStreams>()

  async transcribe(input: WhisperTranscriptionInput): Promise<WhisperTranscriptionResult> {
    await assertReadableAudio(input.audioPath)
    const options = normalizeOptions(input.options)
    await assertFfmpegAvailable(options.ffmpegPath)
    const runnerPath = await getRunnerPath()
    const warnings: string[] = []

    if (options.speakerDiarization) {
      warnings.push(
        'Speaker diarization is not supported by native OpenAI Whisper; segments use speaker: null'
      )
    }

    const request = JSON.stringify({
      audioPath: input.audioPath,
      model: options.model,
      task: options.task,
      language: options.language,
      wordTimestamps: options.wordTimestamps,
      temperature: options.temperature,
      beamSize: options.beamSize,
      bestOf: options.bestOf,
      conditionOnPreviousText: options.conditionOnPreviousText,
      initialPrompt: options.initialPrompt,
      clipTimestamps: options.clipTimestamps,
      device: options.device,
      fp16: options.fp16,
      threads: options.threads,
      modelDir: options.modelDir
    })

    const startedAt = Date.now()
    let result: SpawnResult
    try {
      result = await runProcess(
        options.pythonPath,
        [runnerPath],
        request,
        options.timeoutMs,
        createRunnerEnv(options),
        (child) => this.activeJobs.set(input.jobId, child)
      )
    } catch (error) {
      if (error instanceof WhisperTranscriptionError) throw error
      throw new WhisperTranscriptionError(
        'missing-runtime',
        'Unable to start the Whisper Python runtime',
        error instanceof Error ? error.message : String(error)
      )
    } finally {
      this.activeJobs.delete(input.jobId)
    }

    if (result.signal) {
      throw new WhisperTranscriptionError(
        'cancelled',
        `Whisper transcription was interrupted by ${result.signal}`
      )
    }

    const payload = parseRunnerResponse(result.stdout, result.stderr)
    if (!payload.ok) {
      throw new WhisperTranscriptionError(
        mapErrorCode(payload.code),
        payload.message ?? 'Whisper transcription failed',
        payload.details ?? result.stderr
      )
    }

    const segments = (payload.segments ?? []).map((segment, index) => ({
      id: segment.id || `segment-${index + 1}`,
      startMs: segment.startMs,
      endMs: segment.endMs,
      speaker: null,
      text: segment.text,
      confidence: segment.confidence ?? null
    }))

    return {
      text: payload.text ?? '',
      segments,
      metadata: {
        runtime: 'openai-whisper-python',
        model: options.model,
        task: options.task,
        language: payload.language ?? options.language ?? null,
        device: options.device,
        resourceProfile: options.resourceProfile,
        durationMs: Date.now() - startedAt
      },
      warnings
    }
  }

  async cancel(jobId: string): Promise<void> {
    const child = this.activeJobs.get(jobId)
    if (!child) return
    child.kill('SIGTERM')
    this.activeJobs.delete(jobId)
  }
}

export function createWhisperPythonEngine(): TranscriptionEngine {
  return new WhisperPythonEngine()
}

export function createWhisperJobId(): string {
  return randomUUID()
}

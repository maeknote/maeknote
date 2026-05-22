import { spawn, type ChildProcess } from 'child_process'
import { closeSync, existsSync, openSync, readFileSync, unlinkSync } from 'fs'
import { mkdir, readFile, stat } from 'fs/promises'
import { availableParallelism, cpus, tmpdir } from 'os'
import { basename, dirname, extname, join } from 'path'
import type { MeetingTranscriptionSegment } from '../../../../shared/meeting-notes'
import {
  WhisperTranscriptionError,
  type TranscriptionEngine,
  type WhisperDevice,
  type WhisperModelName,
  type WhisperResourceProfile,
  type WhisperTask,
  type WhisperTranscriptionInput,
  type WhisperTranscriptionOptions,
  type WhisperTranscriptionResult
} from './types'

const SUPPORTED_MODELS = new Set<WhisperModelName>([
  'small',
  'small.en',
  'medium',
  'medium.en',
  'turbo',
  'large-v3-turbo'
])

const DEFAULT_TIMEOUT_MS = 1000 * 60 * 60
const DEFAULT_FFMPEG_PATHS = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg']
const DEFAULT_CLI_NAMES = process.platform === 'win32' ? ['whisper-cli.exe'] : ['whisper-cli']
const DEFAULT_FFMPEG_NAMES = process.platform === 'win32' ? ['ffmpeg.exe'] : ['ffmpeg']
const PROCESS_STDIO_STRATEGY = 'temp-file-fds'

interface NormalizedOptions {
  model: WhisperModelName
  task: WhisperTask
  language: string
  wordTimestamps: boolean
  temperature?: number
  beamSize?: number
  bestOf?: number
  initialPrompt?: string
  clipTimestamps?: string
  speakerDiarization: boolean
  resourceProfile: WhisperResourceProfile
  device: WhisperDevice
  threads: number
  modelDir?: string
  ffmpegPath?: string
  cliPath?: string
  timeoutMs: number
}

interface SpawnResult {
  exitCode: number | null
  signal: NodeJS.Signals | null
  stdout: string
  stderr: string
}

interface WhisperCppJsonSegment {
  text?: string
  timestamps?: {
    from?: string
    to?: string
  }
  offsets?: {
    from?: number
    to?: number
  }
}

interface WhisperCppJsonPayload {
  result?: {
    language?: string
  }
  transcription?: WhisperCppJsonSegment[]
  text?: string
  segments?: WhisperCppJsonSegment[]
}

export interface WhisperCppRuntimeDiagnostics {
  archKey: string
  cwd: string
  resourcesPath: string | null
  resourceRoots: string[]
  cliPath: string | null
  modelPath: string | null
  ffmpegPath: string | null
  ggmlBackendPath: string | null
  stdioStrategy: string
  errors: Array<{ code: string; message: string; details?: string }>
}

function normalizeOptions(options: WhisperTranscriptionOptions = {}): NormalizedOptions {
  const resourceProfile = options.resourceProfile ?? 'low-memory'
  const model = options.model ?? 'small'
  const task = options.task ?? 'transcribe'

  if (!SUPPORTED_MODELS.has(model)) {
    throw new WhisperTranscriptionError('unsupported-model', `Unsupported Whisper model: ${model}`)
  }

  if (task !== 'transcribe') {
    throw new WhisperTranscriptionError(
      'unsupported-option',
      'Meeting Notes only supports transcription with whisper.cpp'
    )
  }

  return {
    model,
    task,
    language: options.language?.trim() || 'auto',
    wordTimestamps: options.wordTimestamps ?? false,
    temperature: options.temperature,
    beamSize: options.beamSize,
    bestOf: options.bestOf,
    initialPrompt: options.initialPrompt,
    clipTimestamps: options.clipTimestamps,
    speakerDiarization: options.speakerDiarization ?? false,
    resourceProfile,
    device: options.device ?? 'cpu',
    threads: options.threads ?? getDefaultThreads(resourceProfile),
    modelDir: options.modelDir ?? process.env.MAEKNOTE_WHISPER_CPP_MODEL_DIR,
    ffmpegPath: options.ffmpegPath ?? process.env.MAEKNOTE_FFMPEG_PATH,
    cliPath: process.env.MAEKNOTE_WHISPER_CPP_CLI,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  }
}

function getDefaultThreads(resourceProfile: WhisperResourceProfile): number {
  if (resourceProfile === 'low-memory') return 2
  const parallelism = availableParallelism()
  if (resourceProfile === 'accuracy') return Math.max(2, Math.min(8, parallelism))
  return Math.max(2, Math.min(4, parallelism))
}

function getArchKey(): string {
  return `${process.platform}-${process.arch}`
}

function getResourceRoots(): string[] {
  const envRoot = process.env.MAEKNOTE_MEETING_NOTES_RESOURCE_ROOT
  const roots = [envRoot, join(process.cwd(), 'resources', 'meeting-notes')].filter(
    (value): value is string => Boolean(value)
  )
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  if (resourcesPath) roots.unshift(join(resourcesPath, 'meeting-notes'))
  return Array.from(new Set(roots))
}

function findExistingFile(paths: string[]): string | null {
  return paths.find((candidate) => existsSync(candidate)) ?? null
}

function resolveWhisperCli(options: NormalizedOptions): string {
  if (options.cliPath) {
    if (existsSync(options.cliPath)) return options.cliPath
    throw new WhisperTranscriptionError(
      'missing-runtime',
      `whisper.cpp CLI was not found at ${options.cliPath}`
    )
  }

  const archKey = getArchKey()
  const candidates = getResourceRoots().flatMap((root) =>
    DEFAULT_CLI_NAMES.flatMap((name) => [
      join(root, 'whisper.cpp', archKey, name),
      join(root, 'whisper.cpp', archKey, 'bin', name),
      join(root, 'whisper.cpp', name),
      join(root, 'bin', archKey, name),
      join(root, 'bin', name)
    ])
  )
  const resolved = findExistingFile(candidates)
  if (resolved) return resolved

  throw new WhisperTranscriptionError(
    'missing-runtime',
    [
      'whisper.cpp CLI is not installed for Meeting Notes.',
      'Set MAEKNOTE_WHISPER_CPP_CLI for development or package whisper-cli under resources/meeting-notes/whisper.cpp/<platform-arch>/'
    ].join(' ')
  )
}

function resolveFfmpeg(options: NormalizedOptions): string | null {
  if (options.ffmpegPath) {
    if (existsSync(options.ffmpegPath)) return options.ffmpegPath
    throw new WhisperTranscriptionError(
      'missing-ffmpeg',
      `ffmpeg was not found at ${options.ffmpegPath}`
    )
  }

  const archKey = getArchKey()
  const candidates = getResourceRoots().flatMap((root) =>
    DEFAULT_FFMPEG_NAMES.flatMap((name) => [
      join(root, 'ffmpeg', archKey, name),
      join(root, 'ffmpeg', archKey, 'bin', name),
      join(root, 'ffmpeg', name),
      join(root, 'bin', archKey, name),
      join(root, 'bin', name)
    ])
  )
  return findExistingFile([...candidates, ...getFfmpegStaticCandidates(), ...DEFAULT_FFMPEG_PATHS])
}

function getFfmpegStaticCandidates(): string[] {
  const binaryName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  return [
    resourcesPath
      ? join(resourcesPath, 'app.asar.unpacked', 'node_modules', 'ffmpeg-static', binaryName)
      : null,
    resourcesPath ? join(resourcesPath, 'app', 'node_modules', 'ffmpeg-static', binaryName) : null,
    join(process.cwd(), 'node_modules', 'ffmpeg-static', binaryName)
  ].filter((candidate): candidate is string => Boolean(candidate))
}

function getModelFileName(model: WhisperModelName): string {
  if (model === 'turbo') return 'ggml-large-v3-turbo.bin'
  return `ggml-${model}.bin`
}

function resolveModelPath(options: NormalizedOptions): string {
  const fileName = getModelFileName(options.model)
  const modelDirs = [
    options.modelDir,
    ...getResourceRoots().flatMap((root) => [
      join(root, 'models'),
      join(root, 'whisper.cpp', 'models')
    ])
  ].filter((value): value is string => Boolean(value))

  const resolved = findExistingFile(modelDirs.map((dir) => join(dir, fileName)))
  if (resolved) return resolved

  throw new WhisperTranscriptionError(
    'missing-model',
    [
      `Whisper.cpp model file is missing: ${fileName}.`,
      'Set MAEKNOTE_WHISPER_CPP_MODEL_DIR for development or package ggml model files under resources/meeting-notes/models/'
    ].join(' ')
  )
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
  timeoutMs: number,
  env?: NodeJS.ProcessEnv,
  onChild?: (child: ChildProcess) => void
): Promise<SpawnResult> {
  return new Promise((resolve, reject) => {
    const logPrefix = join(
      tmpdir(),
      `maeknote-${basename(command)}-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`
    )
    const stdoutPath = `${logPrefix}.stdout.log`
    const stderrPath = `${logPrefix}.stderr.log`
    const stdoutFd = openSync(stdoutPath, 'w')
    const stderrFd = openSync(stderrPath, 'w')
    let child: ChildProcess
    try {
      child = spawn(command, args, { stdio: ['ignore', stdoutFd, stderrFd], env })
    } catch (error) {
      cleanupProcessLogs(stdoutFd, stderrFd, stdoutPath, stderrPath)
      reject(error)
      return
    }
    onChild?.(child)
    let settled = false

    const finish = (
      callback: (stdout: string, stderr: string) => void,
      fallbackError?: unknown
    ): void => {
      const stdout = readProcessLog(stdoutFd, stdoutPath)
      const stderr = readProcessLog(stderrFd, stderrPath)
      cleanupProcessLogFiles(stdoutPath, stderrPath)
      if (fallbackError) {
        reject(fallbackError)
        return
      }
      callback(stdout, stderr)
    }

    const timeout = setTimeout(() => {
      if (settled) return
      child.kill('SIGTERM')
      settled = true
      finish(
        () => undefined,
        new WhisperTranscriptionError('timeout', `Process timed out: ${basename(command)}`)
      )
    }, timeoutMs)

    child.on('error', (error) => {
      if (settled) return
      clearTimeout(timeout)
      settled = true
      finish(() => undefined, error)
    })
    child.on('close', (exitCode, signal) => {
      if (settled) return
      clearTimeout(timeout)
      settled = true
      finish((stdout, stderr) => {
        resolve({ exitCode, signal, stdout, stderr })
      })
    })
  })
}

function readProcessLog(fd: number, path: string): string {
  try {
    closeSync(fd)
  } catch {
    // The process may already have closed the descriptor on spawn failure.
  }
  try {
    return readFileSyncUtf8(path)
  } catch {
    return ''
  }
}

function readFileSyncUtf8(path: string): string {
  return existsSync(path) ? readFileSync(path, 'utf-8') : ''
}

function cleanupProcessLogs(
  stdoutFd: number,
  stderrFd: number,
  stdoutPath: string,
  stderrPath: string
): void {
  try {
    closeSync(stdoutFd)
  } catch {
    // Ignore cleanup failures.
  }
  try {
    closeSync(stderrFd)
  } catch {
    // Ignore cleanup failures.
  }
  cleanupProcessLogFiles(stdoutPath, stderrPath)
}

function cleanupProcessLogFiles(stdoutPath: string, stderrPath: string): void {
  for (const path of [stdoutPath, stderrPath]) {
    try {
      unlinkSync(path)
    } catch {
      // Ignore cleanup failures.
    }
  }
}

function resolveGgmlBackendPath(binaryPath: string): string | null {
  if (process.env.GGML_BACKEND_PATH) return process.env.GGML_BACKEND_PATH
  const libexecDir = join(dirname(binaryPath), '..', 'libexec')
  const modelName = cpus()[0]?.model ?? ''
  const preferredNames =
    process.platform === 'darwin' && process.arch === 'arm64'
      ? [
          modelName.includes('M4')
            ? 'libggml-cpu-apple_m4.so'
            : modelName.includes('M2') || modelName.includes('M3')
              ? 'libggml-cpu-apple_m2_m3.so'
              : 'libggml-cpu-apple_m1.so',
          'libggml-cpu-apple_m4.so',
          'libggml-cpu-apple_m2_m3.so',
          'libggml-cpu-apple_m1.so'
        ]
      : ['libggml-cpu.so']
  return findExistingFile(preferredNames.map((name) => join(libexecDir, name)))
}

function createProcessEnv(binaryPath: string): NodeJS.ProcessEnv {
  const ggmlBackendPath = resolveGgmlBackendPath(binaryPath)
  const libDir = join(dirname(binaryPath), '..', 'lib')
  return {
    ...process.env,
    PATH: `${dirname(binaryPath)}:${process.env.PATH ?? ''}`,
    DYLD_LIBRARY_PATH: `${libDir}:${process.env.DYLD_LIBRARY_PATH ?? ''}`,
    ...(ggmlBackendPath ? { GGML_BACKEND_PATH: ggmlBackendPath } : {})
  }
}

async function createTempJobDir(jobId: string): Promise<string> {
  const jobDir = join(tmpdir(), 'maeknote-whisper-cpp', jobId.replace(/[^a-zA-Z0-9._-]/g, '-'))
  await mkdir(jobDir, { recursive: true })
  return jobDir
}

async function convertToWhisperWav(
  inputPath: string,
  jobDir: string,
  options: NormalizedOptions,
  onChild: (child: ChildProcess) => void
): Promise<string> {
  const extension = extname(inputPath).toLowerCase()
  if (extension === '.wav' && !parseClipTimestamps(options.clipTimestamps)) {
    return inputPath
  }

  const ffmpegPath = resolveFfmpeg(options)
  if (!ffmpegPath) {
    throw new WhisperTranscriptionError(
      'missing-ffmpeg',
      [
        'ffmpeg is required to convert this audio file before whisper.cpp can transcribe it.',
        'Set MAEKNOTE_FFMPEG_PATH for development or package ffmpeg under resources/meeting-notes/ffmpeg/<platform-arch>/'
      ].join(' ')
    )
  }

  const outputPath = join(jobDir, 'input-16khz-mono.wav')
  let result: SpawnResult
  try {
    result = await runProcess(
      ffmpegPath,
      buildFfmpegArgs(inputPath, outputPath, options),
      options.timeoutMs,
      createProcessEnv(ffmpegPath),
      onChild
    )
  } catch (error) {
    if (error instanceof WhisperTranscriptionError) throw error
    throw new WhisperTranscriptionError(
      'missing-ffmpeg',
      `Unable to start ffmpeg at ${ffmpegPath}`,
      error instanceof Error ? error.message : String(error)
    )
  }

  if (result.exitCode !== 0 || result.signal) {
    throw new WhisperTranscriptionError(
      'missing-ffmpeg',
      'ffmpeg failed while preparing audio for whisper.cpp',
      result.stderr || result.stdout
    )
  }

  return outputPath
}

function buildFfmpegArgs(
  inputPath: string,
  outputPath: string,
  options: NormalizedOptions
): string[] {
  const args = ['-y']
  const clip = parseClipTimestamps(options.clipTimestamps)
  if (clip) args.push('-ss', String(clip.startSeconds))
  args.push('-i', inputPath)
  if (clip) args.push('-t', String(clip.durationSeconds))
  args.push('-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', outputPath)
  return args
}

function parseClipTimestamps(
  value: string | undefined
): { startSeconds: number; durationSeconds: number } | null {
  if (!value) return null
  const [rawStart, rawEnd] = value
    .split(',')
    .map((part) => Number.parseFloat(part.trim()))
    .filter((part) => Number.isFinite(part))
  if (rawStart === undefined || rawEnd === undefined || rawEnd <= rawStart) return null
  return {
    startSeconds: Math.max(0, rawStart),
    durationSeconds: rawEnd - rawStart
  }
}

function buildWhisperArgs(
  options: NormalizedOptions,
  modelPath: string,
  wavPath: string,
  outputBasePath: string
): string[] {
  const args = [
    '-m',
    modelPath,
    '-f',
    wavPath,
    '-l',
    options.language,
    '-t',
    String(options.threads),
    '-oj',
    '-ojf',
    '-of',
    outputBasePath,
    '-np'
  ]

  if (options.temperature !== undefined) args.push('-tp', String(options.temperature))
  if (options.bestOf !== undefined) args.push('-bo', String(options.bestOf))
  if (options.beamSize !== undefined) args.push('-bs', String(options.beamSize))
  if (options.initialPrompt) args.push('--prompt', options.initialPrompt)
  if (options.wordTimestamps) args.push('-dtw', getDtwPreset(options.model))
  if (options.device === 'cpu') args.push('-ng')

  return args
}

function getDtwPreset(model: WhisperModelName): string {
  if (model === 'turbo' || model === 'large-v3-turbo') return 'large.v3.turbo'
  return model
}

function parseTimestampToMs(value: string | undefined): number | null {
  if (!value) return null
  const match = value.match(/(\d+):(\d+):(\d+)(?:[,.](\d+))?/)
  if (!match) return null
  const [, hours, minutes, seconds, fraction = '0'] = match
  const fractionMs = Number.parseInt(fraction.padEnd(3, '0').slice(0, 3), 10)
  return (
    Number.parseInt(hours, 10) * 3600000 +
    Number.parseInt(minutes, 10) * 60000 +
    Number.parseInt(seconds, 10) * 1000 +
    fractionMs
  )
}

function normalizeSegments(payload: WhisperCppJsonPayload): MeetingTranscriptionSegment[] {
  const rawSegments = payload.transcription ?? payload.segments ?? []
  return rawSegments.map((segment, index) => {
    const startMs =
      typeof segment.offsets?.from === 'number'
        ? segment.offsets.from
        : (parseTimestampToMs(segment.timestamps?.from) ?? 0)
    const endMs =
      typeof segment.offsets?.to === 'number'
        ? segment.offsets.to
        : (parseTimestampToMs(segment.timestamps?.to) ?? startMs)

    return {
      id: `segment-${index + 1}`,
      startMs,
      endMs,
      speaker: null,
      text: segment.text?.trim() ?? '',
      confidence: null
    }
  })
}

async function parseWhisperJson(
  outputPath: string,
  stdout: string
): Promise<WhisperCppJsonPayload> {
  const candidates = [`${outputPath}.json`, outputPath]
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue
    return JSON.parse(await readFile(candidate, 'utf-8')) as WhisperCppJsonPayload
  }
  try {
    return JSON.parse(stdout) as WhisperCppJsonPayload
  } catch {
    throw new WhisperTranscriptionError(
      'invalid-output',
      'whisper.cpp did not produce a readable JSON transcript'
    )
  }
}

function getTranscriptText(
  payload: WhisperCppJsonPayload,
  segments: MeetingTranscriptionSegment[]
): string {
  if (typeof payload.text === 'string') return payload.text.trim()
  return segments
    .map((segment) => segment.text)
    .join(' ')
    .trim()
}

function buildWarnings(options: NormalizedOptions, modelPath: string): string[] {
  const warnings: string[] = []
  if (options.speakerDiarization) {
    warnings.push(
      'Speaker diarization is not enabled for this whisper.cpp runtime; segments use speaker: null'
    )
  }
  if (options.wordTimestamps) {
    warnings.push(
      'Word timestamp output is not exposed by the current whisper.cpp transcript parser; segment timestamps are still returned'
    )
  }
  if (options.language !== 'auto' && options.language !== 'en' && options.model.endsWith('.en')) {
    warnings.push(
      `The selected model ${options.model} is English-only; use a multilingual model for ${options.language}`
    )
  }
  if (options.model === 'turbo') {
    warnings.push('Turbo maps to the whisper.cpp large-v3-turbo model file')
  }
  if (modelPath.includes('-q5_0')) {
    warnings.push('Using a quantized whisper.cpp model may trade accuracy for lower memory use')
  }
  return warnings
}

export class WhisperCppEngine implements TranscriptionEngine {
  private readonly activeJobs = new Map<string, ChildProcess>()

  async transcribe(input: WhisperTranscriptionInput): Promise<WhisperTranscriptionResult> {
    await assertReadableAudio(input.audioPath)
    const options = normalizeOptions(input.options)
    const cliPath = resolveWhisperCli(options)
    const modelPath = resolveModelPath(options)
    const jobDir = await createTempJobDir(input.jobId)
    const outputBasePath = join(jobDir, 'transcript')
    const startedAt = Date.now()

    const wavPath = await convertToWhisperWav(input.audioPath, jobDir, options, (child) => {
      this.activeJobs.set(input.jobId, child)
    })

    let result: SpawnResult
    try {
      result = await runProcess(
        cliPath,
        buildWhisperArgs(options, modelPath, wavPath, outputBasePath),
        options.timeoutMs,
        createProcessEnv(cliPath),
        (child) => this.activeJobs.set(input.jobId, child)
      )
    } catch (error) {
      if (error instanceof WhisperTranscriptionError) throw error
      throw new WhisperTranscriptionError(
        'missing-runtime',
        'Unable to start the whisper.cpp CLI runtime',
        error instanceof Error ? error.message : String(error)
      )
    } finally {
      this.activeJobs.delete(input.jobId)
    }

    if (result.signal) {
      throw new WhisperTranscriptionError(
        'cancelled',
        `whisper.cpp transcription was interrupted by ${result.signal}`,
        result.stderr || result.stdout
      )
    }
    if (result.exitCode !== 0) {
      throw new WhisperTranscriptionError(
        'process-failed',
        'whisper.cpp transcription failed',
        result.stderr || result.stdout
      )
    }

    const payload = await parseWhisperJson(outputBasePath, result.stdout)
    const segments = normalizeSegments(payload)
    const text = getTranscriptText(payload, segments)

    return {
      text,
      segments,
      metadata: {
        runtime: 'whisper.cpp-cli',
        model: options.model,
        task: options.task,
        language:
          payload.result?.language ?? (options.language === 'auto' ? null : options.language),
        device: options.device,
        resourceProfile: options.resourceProfile,
        durationMs: Date.now() - startedAt
      },
      warnings: buildWarnings(options, modelPath)
    }
  }

  async cancel(jobId: string): Promise<void> {
    const child = this.activeJobs.get(jobId)
    if (!child) return
    child.kill('SIGTERM')
    this.activeJobs.delete(jobId)
  }
}

export function createWhisperCppEngine(): TranscriptionEngine {
  return new WhisperCppEngine()
}

function captureDiagnosticError(error: unknown): {
  code: string
  message: string
  details?: string
} {
  if (error instanceof WhisperTranscriptionError) {
    return {
      code: error.code,
      message: error.message,
      details: error.details
    }
  }
  return {
    code: 'unknown',
    message: error instanceof Error ? error.message : String(error)
  }
}

export function getWhisperCppRuntimeDiagnostics(
  options: WhisperTranscriptionOptions = {}
): WhisperCppRuntimeDiagnostics {
  const diagnostics: WhisperCppRuntimeDiagnostics = {
    archKey: getArchKey(),
    cwd: process.cwd(),
    resourcesPath: (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath ?? null,
    resourceRoots: getResourceRoots(),
    cliPath: null,
    modelPath: null,
    ffmpegPath: null,
    ggmlBackendPath: null,
    stdioStrategy: PROCESS_STDIO_STRATEGY,
    errors: []
  }

  let normalized: NormalizedOptions
  try {
    normalized = normalizeOptions(options)
  } catch (error) {
    diagnostics.errors.push(captureDiagnosticError(error))
    return diagnostics
  }

  try {
    diagnostics.cliPath = resolveWhisperCli(normalized)
    diagnostics.ggmlBackendPath = resolveGgmlBackendPath(diagnostics.cliPath)
  } catch (error) {
    diagnostics.errors.push(captureDiagnosticError(error))
  }

  try {
    diagnostics.modelPath = resolveModelPath(normalized)
  } catch (error) {
    diagnostics.errors.push(captureDiagnosticError(error))
  }

  try {
    diagnostics.ffmpegPath = resolveFfmpeg(normalized)
  } catch (error) {
    diagnostics.errors.push(captureDiagnosticError(error))
  }

  return diagnostics
}

import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  shell,
  systemPreferences,
  type IpcMain,
  type Session
} from 'electron'
import { is } from '@electron-toolkit/utils'
import { spawn, type ChildProcess } from 'child_process'
import { release } from 'os'
import { basename, extname, join, relative, resolve } from 'path'
import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'fs'
import {
  appendFile,
  copyFile,
  mkdir,
  readdir,
  readFile,
  rename,
  stat,
  writeFile
} from 'fs/promises'
import { MEETING_NOTES_IPC_CHANNELS } from '../../../shared/meeting-notes'
import { WhisperTranscriptionError } from './engines/types'
import { meetingNotesModelManager } from './modelManager'
import { meetingTranscriptionService } from './transcription/transcriptionService'
import type {
  GetRecordingWindowContextResult,
  ImportAudioResult,
  MeetingArtifactItem,
  MeetingArtifactSummary,
  MeetingArtifactSummaryResult,
  MeetingModelCatalogResult,
  MeetingModelDownloadRequest,
  MeetingModelRemoveRequest,
  MeetingModelStatusesResult,
  MeetingModelStatus,
  MeetingModelStatusResult,
  MeetingNotesResult,
  MeetingRecordingControlRequest,
  MeetingRecordingFailRequest,
  MeetingRecordingPermissionSettingsRequest,
  MeetingRecordingPermissions,
  MeetingRecordingPermissionStatus,
  MeetingRecordingRequest,
  MeetingRecordingAudioSourceRequest,
  MeetingRecordingAudioSourceResult,
  MeetingRecordingSource,
  MeetingRecordingSaveRequest,
  MeetingRecordingStartRequest,
  MeetingRecordDeleteRequest,
  MeetingRecordDeleteResult,
  MeetingRecordNameRequest,
  MeetingRecordNameResult,
  MeetingRecordSummary,
  MeetingRecordingStatus,
  MeetingRecordingWindowContext,
  MeetingRecordingWindowModeRequest,
  MeetingTranscriptionControlRequest,
  MeetingTranscriptionRequest,
  MeetingTranscriptionSegment,
  MeetingTranscriptionStatus,
  MeetingTranscriptCopyResult,
  MeetingTranscriptTextRequest,
  MeetingTranscriptTextResult,
  RecordingPermissionsResult,
  RecordingStatusResult,
  TranscriptionStatusResult
} from '../../../shared/meeting-notes'

interface RegisterMeetingNotesHandlersOptions {
  rendererHtmlPath: string
  rendererDevUrl: string | undefined
  preloadPath: string
}

const recordingWindows = new Map<string, BrowserWindow>()
const recordingWindowContexts = new Map<number, MeetingRecordingWindowContext>()
const recordingStatuses = new Map<string, MeetingRecordingStatus>()
const transcriptionStatuses = new Map<string, MeetingTranscriptionStatus>()
const transcriptionTimers = new Map<string, Array<ReturnType<typeof setTimeout>>>()
const nativeRecorderSessions = new Map<string, NativeRecorderSession>()
const mediaPermissionHandlerSessions = new WeakSet<Session>()
let modelStatusListenerRegistered = false
let nativePermissionQueue: Promise<unknown> = Promise.resolve()
let cachedNativeMicrophoneStatus: {
  status: MeetingRecordingPermissionStatus
  readAt: number
} | null = null
const MICROPHONE_SETTINGS_URL =
  'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'
// macOS 15 renamed this pane to "Screen & System Audio Recording"; the anchor
// is unchanged and it is where CoreAudio process taps are authorized.
const SYSTEM_AUDIO_SETTINGS_URL =
  'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
const MICROPHONE_DENIED_MESSAGE =
  'Microphone access is denied for Maek Note Recorder. Allow it under System Settings > Privacy & Security > Microphone, then try again.'
const MICROPHONE_UNCONFIRMED_MESSAGE =
  'Microphone access could not be confirmed for Maek Note Recorder. Allow microphone access, then try again.'
const PERMISSION_EVENT_LOG_FOLDER = 'maeknote-meeting-notes'
const NATIVE_PERMISSION_STATUS_CACHE_MS = 1_500
const NATIVE_PERMISSION_STATUS_TIMEOUT_MS = 10_000
const NATIVE_PERMISSION_REQUEST_TIMEOUT_MS = 120_000
const RECORDING_EXTENSIONS = new Set(['.webm', '.mp4', '.m4a', '.ogg', '.wav', '.mp3', '.aac'])
const TRANSCRIPT_EXTENSIONS = new Set(['.json', '.txt', '.md', '.srt', '.vtt'])
const RECORDS_FOLDER_NAME = 'records'
const RECORD_META_FILE = 'record.json'
const RECORDING_LOG_FILE = 'meeting-recorder.log'
const MEETING_MARKER_FILE = '.maek-meeting.json'
const SYNTHETIC_TRANSCRIPTION_MIN_MS = 12_000
const SYNTHETIC_TRANSCRIPTION_MAX_MS = 240_000
const SYNTHETIC_TRANSCRIPTION_PROGRESS_CAP = 92
const SYNTHETIC_IMPORTED_AUDIO_BYTES_PER_SECOND = 16_000

interface StoredRecordMeta {
  name?: string
  source?: MeetingRecordingStatus['source']
  durationMs?: number
  mimeType?: string | null
  audioPath?: string | null
  transcriptPath?: string | null
  transcriptionState?: MeetingTranscriptionStatus['state'] | null
  capture?: {
    engine: 'macos-coreaudio-process-tap' | 'imported' | 'web-mediarecorder'
    sampleRate?: number
    channels?: number
    source?: MeetingRecordingStatus['source']
    durationMs?: number
  }
  createdAt?: number
  updatedAt?: number
}

type NativeRecorderEvent =
  | { type: 'ready'; sampleRate: number; channels: number }
  | { type: 'levels'; mic?: number; system?: number }
  | { type: 'recording'; elapsedMs: number }
  | { type: 'warning'; code: string; message: string }
  | { type: 'diagnostic'; stage: string; [key: string]: unknown }
  | { type: 'stopped'; audioPath: string; durationMs: number; mimeType: string }
  | { type: 'error'; code: string; message: string }

interface NativeRecorderSession {
  process: ChildProcess
  key: string
  recordFolderPath: string
  commandFilePath: string
  eventLogPath: string
  eventLogOffset: number
  eventPollTimer: ReturnType<typeof setInterval> | null
  sampleRate: number | null
  channels: number | null
  stopPromise: Promise<MeetingRecordingStatus>
  resolveStop: (status: MeetingRecordingStatus) => void
  rejectStop: (error: Error) => void
  stopped: boolean
  launchedThroughAppBundle: boolean
}

function getRecordingLogPath(): string {
  return join(app.getPath('logs'), RECORDING_LOG_FILE)
}

function redactPathForLog(value: string): string {
  return value.replaceAll(app.getPath('home'), '~')
}

function logRecordingDiagnostic(message: string, details?: Record<string, unknown>): void {
  const detailText = details
    ? ` ${JSON.stringify(details, (_, value) => {
        return typeof value === 'string' ? redactPathForLog(value) : value
      })}`
    : ''
  const line = `[${new Date().toISOString()}] ${message}${detailText}\n`
  void mkdir(app.getPath('logs'), { recursive: true })
    .then(() => appendFile(getRecordingLogPath(), line, 'utf-8'))
    .catch(() => undefined)
}

function hasActiveRecording(status: MeetingRecordingStatus | null): boolean {
  return status?.state === 'recording' || status?.state === 'paused'
}

function hasActiveTranscription(status: MeetingTranscriptionStatus | null): boolean {
  return status?.state === 'queued' || status?.state === 'transcribing'
}

function sourceNeedsMicrophone(source: MeetingRecordingSource): boolean {
  return source === 'microphone' || source === 'microphone-system'
}

function getStatusKey(req: {
  meetingFolderPath: string
  recordFolderPath?: string | null
}): string {
  return req.recordFolderPath ?? req.meetingFolderPath
}

function createIdleStatus(req: MeetingRecordingRequest): MeetingRecordingStatus {
  const recordName = req.recordFolderPath ? basename(req.recordFolderPath) : 'New recording'
  return {
    meetingFolderPath: req.meetingFolderPath,
    meetingTitle: req.meetingTitle,
    recordFolderPath: req.recordFolderPath ?? null,
    recordName,
    state: 'idle',
    source: null,
    startedAt: null,
    pausedAt: null,
    elapsedMs: 0,
    recordingPath: null,
    mimeType: null,
    readyForTranscription: false,
    micLevel: 0,
    systemLevel: 0,
    warnings: [],
    captureEngine: undefined,
    error: null
  }
}

function getStatus(req: MeetingRecordingRequest): MeetingRecordingStatus {
  const existing = recordingStatuses.get(getStatusKey(req))
  if (existing) return existing

  const status = createIdleStatus(req)
  recordingStatuses.set(getStatusKey(status), status)
  return status
}

function getStatusForRequest(req: MeetingRecordingControlRequest): MeetingRecordingStatus | null {
  const exact = recordingStatuses.get(getStatusKey(req))
  if (exact) return exact

  if (req.recordFolderPath) return null
  for (const status of recordingStatuses.values()) {
    if (status.meetingFolderPath === req.meetingFolderPath && hasActiveRecording(status)) {
      return status
    }
  }
  for (const status of recordingStatuses.values()) {
    if (status.meetingFolderPath === req.meetingFolderPath && status.recordingPath) {
      return status
    }
  }
  return null
}

async function getArtifactItems(
  directoryPath: string,
  extensions: Set<string>
): Promise<MeetingArtifactItem[]> {
  if (!existsSync(directoryPath)) return []

  const entries = await readdir(directoryPath, { withFileTypes: true })
  const items: MeetingArtifactItem[] = []
  for (const entry of entries) {
    if (!entry.isFile()) continue
    if (entry.name === RECORD_META_FILE) continue
    const extension = extname(entry.name).toLowerCase()
    if (!extensions.has(extension)) continue

    const path = join(directoryPath, entry.name)
    const fileStats = await stat(path)
    if (!fileStats.isFile() || fileStats.size === 0) continue

    items.push({
      path,
      name: entry.name,
      sizeBytes: fileStats.size,
      updatedAt: fileStats.mtimeMs
    })
  }

  return items.sort((a, b) => b.updatedAt - a.updatedAt)
}

function getRecordsRoot(meetingFolderPath: string): string {
  return join(meetingFolderPath, RECORDS_FOLDER_NAME)
}

async function readRecordMeta(recordFolderPath: string): Promise<StoredRecordMeta> {
  const metaPath = join(recordFolderPath, RECORD_META_FILE)
  if (!existsSync(metaPath)) return {}

  try {
    return JSON.parse(await readFile(metaPath, 'utf-8')) as StoredRecordMeta
  } catch {
    return {}
  }
}

async function writeRecordMeta(
  recordFolderPath: string,
  patch: StoredRecordMeta
): Promise<StoredRecordMeta> {
  await mkdir(recordFolderPath, { recursive: true })
  const previous = await readRecordMeta(recordFolderPath)
  const now = Date.now()
  const next: StoredRecordMeta = {
    ...previous,
    ...patch,
    createdAt: previous.createdAt ?? patch.createdAt ?? now,
    updatedAt: now
  }
  await writeFile(join(recordFolderPath, RECORD_META_FILE), JSON.stringify(next, null, 2), 'utf-8')
  return next
}

function slugifyRecordName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  return slug || 'recording'
}

async function createRecordFolder(meetingFolderPath: string, name: string): Promise<string> {
  await mkdir(getRecordsRoot(meetingFolderPath), { recursive: true })
  const timestamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, '')
  const base = `${timestamp}-${slugifyRecordName(name)}`
  let candidate = join(getRecordsRoot(meetingFolderPath), base)
  let counter = 2
  while (existsSync(candidate)) {
    candidate = join(getRecordsRoot(meetingFolderPath), `${base}-${counter}`)
    counter += 1
  }
  await mkdir(candidate, { recursive: true })
  await writeRecordMeta(candidate, { name, createdAt: Date.now() })
  return candidate
}

async function getUniqueRecordFolderPath(
  meetingFolderPath: string,
  name: string,
  currentPath?: string | null
): Promise<string> {
  const recordsRoot = getRecordsRoot(meetingFolderPath)
  await mkdir(recordsRoot, { recursive: true })
  const base = slugifyRecordName(name)
  let candidate = join(recordsRoot, base)
  let counter = 2

  while (existsSync(candidate) && resolve(candidate) !== resolve(currentPath ?? '')) {
    candidate = join(recordsRoot, `${base}-${counter}`)
    counter += 1
  }

  return candidate
}

function remapRecordPath(
  value: string | null | undefined,
  fromFolder: string,
  toFolder: string
): string | null {
  if (!value) return null
  const relativePath = relative(resolve(fromFolder), resolve(value))
  if (relativePath.length === 0) return toFolder
  if (relativePath.startsWith('..') || relativePath.startsWith('/')) return value
  return join(toFolder, relativePath)
}

async function renameRecordFolderForName(
  meetingFolderPath: string,
  recordFolderPath: string,
  name: string
): Promise<string> {
  const nextFolderPath = await getUniqueRecordFolderPath(meetingFolderPath, name, recordFolderPath)
  if (resolve(nextFolderPath) === resolve(recordFolderPath)) return recordFolderPath

  const previousMeta = await readRecordMeta(recordFolderPath)
  await rename(recordFolderPath, nextFolderPath)
  await writeRecordMeta(nextFolderPath, {
    ...previousMeta,
    name,
    audioPath: remapRecordPath(previousMeta.audioPath, recordFolderPath, nextFolderPath),
    transcriptPath: remapRecordPath(previousMeta.transcriptPath, recordFolderPath, nextFolderPath)
  })
  return nextFolderPath
}

function remapRecordingStatusFolder(
  status: MeetingRecordingStatus,
  nextRecordFolderPath: string
): MeetingRecordingStatus {
  const previousRecordFolderPath = status.recordFolderPath
  if (!previousRecordFolderPath || previousRecordFolderPath === nextRecordFolderPath) return status

  return {
    ...status,
    recordFolderPath: nextRecordFolderPath,
    recordingPath: remapRecordPath(
      status.recordingPath,
      previousRecordFolderPath,
      nextRecordFolderPath
    )
  }
}

function updateRecordIdentity(
  previousRecordFolderPath: string,
  nextStatus: MeetingRecordingStatus
): MeetingRecordingStatus {
  if (nextStatus.recordFolderPath && nextStatus.recordFolderPath !== previousRecordFolderPath) {
    recordingStatuses.delete(previousRecordFolderPath)
    const window = recordingWindows.get(previousRecordFolderPath)
    if (window) {
      recordingWindows.delete(previousRecordFolderPath)
      recordingWindows.set(nextStatus.recordFolderPath, window)
    }
    for (const [webContentsId, context] of recordingWindowContexts.entries()) {
      if (context.recordFolderPath === previousRecordFolderPath) {
        recordingWindowContexts.set(webContentsId, {
          ...context,
          recordFolderPath: nextStatus.recordFolderPath
        })
      }
    }
  }
  return updateStatus(nextStatus)
}

async function getRecordSummary(recordFolderPath: string): Promise<MeetingRecordSummary | null> {
  if (!existsSync(recordFolderPath)) return null
  const folderStats = await stat(recordFolderPath)
  if (!folderStats.isDirectory()) return null

  const meta = await readRecordMeta(recordFolderPath)
  const audioItems = await getArtifactItems(recordFolderPath, RECORDING_EXTENSIONS)
  const transcriptItems = await getArtifactItems(recordFolderPath, TRANSCRIPT_EXTENSIONS)
  const audio = meta.audioPath
    ? (audioItems.find((item) => item.path === meta.audioPath) ?? audioItems[0])
    : audioItems[0]
  const transcript = meta.transcriptPath
    ? (transcriptItems.find((item) => item.path === meta.transcriptPath) ?? transcriptItems[0])
    : transcriptItems[0]
  const updatedAt = Math.max(meta.updatedAt ?? 0, audio?.updatedAt ?? 0, transcript?.updatedAt ?? 0)

  return {
    id: basename(recordFolderPath),
    folderPath: recordFolderPath,
    name: meta.name?.trim() || basename(recordFolderPath),
    audioPath: audio?.path ?? null,
    audioName: audio?.name ?? null,
    transcriptPath: transcript?.path ?? null,
    transcriptName: transcript?.name ?? null,
    durationMs: meta.durationMs ?? 0,
    source: meta.source ?? null,
    createdAt: meta.createdAt ?? folderStats.birthtimeMs,
    updatedAt: updatedAt || folderStats.mtimeMs,
    transcriptionState: meta.transcriptionState ?? null
  }
}

async function getRecordSummaries(meetingFolderPath: string): Promise<MeetingRecordSummary[]> {
  const recordsRoot = getRecordsRoot(meetingFolderPath)
  if (!existsSync(recordsRoot)) return []
  const entries = await readdir(recordsRoot, { withFileTypes: true })
  const records: MeetingRecordSummary[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const record = await getRecordSummary(join(recordsRoot, entry.name))
    if (record) records.push(record)
  }
  return records.sort((a, b) => b.updatedAt - a.updatedAt)
}

async function getArtifactSummary(meetingFolderPath: string): Promise<MeetingArtifactSummary> {
  const records = await getRecordSummaries(meetingFolderPath)
  const legacyRecordings = await getArtifactItems(meetingFolderPath, RECORDING_EXTENSIONS)
  const legacyTranscripts = await getArtifactItems(
    join(meetingFolderPath, 'artifacts'),
    TRANSCRIPT_EXTENSIONS
  )
  const recordings = [
    ...records
      .filter((record) => record.audioPath && record.audioName)
      .map((record) => ({
        path: record.audioPath as string,
        name: record.audioName as string,
        sizeBytes: 0,
        updatedAt: record.updatedAt
      })),
    ...legacyRecordings
  ]
  const transcripts = [
    ...records
      .filter((record) => record.transcriptPath && record.transcriptName)
      .map((record) => ({
        path: record.transcriptPath as string,
        name: record.transcriptName as string,
        sizeBytes: 0,
        updatedAt: record.updatedAt
      })),
    ...legacyTranscripts
  ]

  return { records, recordings, transcripts }
}

function updateStatus(status: MeetingRecordingStatus): MeetingRecordingStatus {
  recordingStatuses.set(getStatusKey(status), status)
  broadcastStatus(status)
  return status
}

function createIdleTranscriptionStatus(
  req: MeetingTranscriptionRequest
): MeetingTranscriptionStatus {
  const recordingStatus = getStatus(req)
  const isReady = recordingStatus.readyForTranscription && Boolean(recordingStatus.recordingPath)
  return {
    meetingFolderPath: req.meetingFolderPath,
    meetingTitle: req.meetingTitle,
    recordFolderPath: recordingStatus.recordFolderPath,
    state: isReady ? 'ready' : 'idle',
    modelName: isReady ? 'Local STT model' : null,
    progress: 0,
    startedAt: null,
    completedAt: null,
    recordingPath: recordingStatus.recordingPath,
    transcriptPath: null,
    segments: [],
    warnings: [],
    error: null
  }
}

function getTranscriptionStatus(req: MeetingTranscriptionRequest): MeetingTranscriptionStatus {
  const existing = transcriptionStatuses.get(getStatusKey(req))
  if (existing && hasActiveTranscription(existing)) return existing

  const next = createIdleTranscriptionStatus(req)
  if (existing && existing.state === 'completed' && existing.recordingPath === next.recordingPath) {
    return existing
  }
  if (existing && existing.state === 'error' && existing.recordingPath === next.recordingPath) {
    return existing
  }
  if (existing && existing.state === 'cancelled' && existing.recordingPath === next.recordingPath) {
    return existing
  }

  transcriptionStatuses.set(getStatusKey(next), next)
  return next
}

async function getStoredTranscriptionStatus(
  req: MeetingTranscriptionRequest
): Promise<MeetingTranscriptionStatus | null> {
  if (!req.recordFolderPath) return null
  const record = await getRecordSummary(req.recordFolderPath)
  if (!record?.transcriptPath) return null

  try {
    const artifact = JSON.parse(await readFile(record.transcriptPath, 'utf-8')) as {
      transcription?: {
        modelName?: string | null
        startedAt?: number | null
        completedAt?: number | null
        error?: string | null
      } | null
      segments?: MeetingTranscriptionSegment[]
      options?: MeetingTranscriptionStatus['options']
      warnings?: string[]
    }
    return {
      meetingFolderPath: req.meetingFolderPath,
      meetingTitle: req.meetingTitle,
      recordFolderPath: req.recordFolderPath,
      state: 'completed',
      modelName: artifact.transcription?.modelName ?? 'Prepared transcript',
      progress: 100,
      startedAt: artifact.transcription?.startedAt ?? null,
      completedAt: artifact.transcription?.completedAt ?? record.updatedAt,
      recordingPath: record.audioPath,
      transcriptPath: record.transcriptPath,
      segments: artifact.segments ?? [],
      options: artifact.options,
      warnings: artifact.warnings ?? [],
      error: artifact.transcription?.error ?? null
    }
  } catch {
    return null
  }
}

function formatSegmentsForClipboard(segments: MeetingTranscriptionSegment[]): string {
  return segments
    .map((segment) => segment.text.trim())
    .filter(Boolean)
    .join('\n')
}

async function getTranscriptText(req: MeetingTranscriptTextRequest): Promise<string> {
  if (!isPathInsideFolder(getRecordsRoot(req.meetingFolderPath), req.recordFolderPath)) {
    throw new Error('Record folder is outside this meeting')
  }

  const record = await getRecordSummary(req.recordFolderPath)
  if (!record?.transcriptPath) {
    throw new Error('Transcript is not available for this recording')
  }

  const artifact = JSON.parse(await readFile(record.transcriptPath, 'utf-8')) as {
    text?: string
    segments?: MeetingTranscriptionSegment[]
  }
  const text =
    typeof artifact.text === 'string'
      ? artifact.text.trim()
      : formatSegmentsForClipboard(artifact.segments ?? [])
  if (!text) throw new Error('Transcript is empty')
  return text
}

function updateTranscriptionStatus(status: MeetingTranscriptionStatus): MeetingTranscriptionStatus {
  transcriptionStatuses.set(getStatusKey(status), status)
  broadcastTranscriptionStatus(status)
  return status
}

function getFailureElapsedMs(status: MeetingRecordingStatus): number {
  if (status.state === 'paused') return status.elapsedMs
  if (status.startedAt) return Date.now() - status.startedAt
  return status.elapsedMs
}

function broadcastStatus(status: MeetingRecordingStatus): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send(MEETING_NOTES_IPC_CHANNELS.RECORDING_STATUS_CHANGED, status)
    }
  }
}

function broadcastTranscriptionStatus(status: MeetingTranscriptionStatus): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send(MEETING_NOTES_IPC_CHANNELS.TRANSCRIPTION_STATUS_CHANGED, status)
    }
  }
}

function broadcastModelStatus(status: MeetingModelStatus): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send(MEETING_NOTES_IPC_CHANNELS.MODEL_STATUS_CHANGED, status)
    }
  }
}

function isRecordingWebContents(webContentsId: number | null | undefined): boolean {
  return typeof webContentsId === 'number' && recordingWindowContexts.has(webContentsId)
}

function isRecordingPermission(permission: string): boolean {
  return permission === 'media' || permission === 'display-capture'
}

function getMediaPermissionStatus(kind: 'microphone' | 'screen'): MeetingRecordingPermissionStatus {
  if (process.platform !== 'darwin' && process.platform !== 'win32') return 'granted'

  try {
    return systemPreferences.getMediaAccessStatus(kind)
  } catch {
    return 'unknown'
  }
}

function getRecordingPermissions(): MeetingRecordingPermissions {
  if (process.platform !== 'darwin') {
    return {
      microphone: getMediaPermissionStatus('microphone'),
      systemAudio: 'unknown',
      canRequestMicrophone: false,
      canOpenSystemSettings: false
    }
  }

  // On macOS the recorder helper is the process that opens the microphone, so
  // the Electron process status describes the wrong TCC subject. The real value
  // is filled in by getRecordingPermissionsAsync from the helper itself.
  return {
    microphone: 'unknown',
    systemAudio: 'unknown',
    canRequestMicrophone: true,
    canOpenSystemSettings: true
  }
}

function mapNativeMicrophonePermissionStatus(
  status: string | null
): MeetingRecordingPermissionStatus {
  switch (status) {
    case 'authorized':
      return 'granted'
    case 'notDetermined':
      return 'not-determined'
    case 'denied':
      return 'denied'
    case 'restricted':
      return 'restricted'
    default:
      return 'unknown'
  }
}

/**
 * Serializes recorder permission commands. Two overlapping launches make
 * LaunchServices activate the already running instance and drop the new
 * arguments, which leaves the caller with an empty event log and no status.
 */
function runNativePermissionCommandExclusively<T>(task: () => Promise<T>): Promise<T> {
  const result = nativePermissionQueue.then(task, task)
  nativePermissionQueue = result.then(
    () => undefined,
    () => undefined
  )
  return result
}

function getCachedNativeMicrophoneStatus(): MeetingRecordingPermissionStatus | null {
  if (!cachedNativeMicrophoneStatus) return null
  if (Date.now() - cachedNativeMicrophoneStatus.readAt > NATIVE_PERMISSION_STATUS_CACHE_MS) {
    return null
  }
  return cachedNativeMicrophoneStatus.status
}

function createPermissionEventLogPath(action: string): string {
  const directory = join(app.getPath('temp'), PERMISSION_EVENT_LOG_FOLDER)
  mkdirSync(directory, { recursive: true })
  return join(directory, `permission-${process.pid}-${Date.now()}-${action}.jsonl`)
}

/** Removes permission probe logs that older builds left in the logs folder. */
function cleanupLegacyPermissionEventLogs(): void {
  try {
    const logsDirectory = app.getPath('logs')
    for (const entry of readdirSync(logsDirectory)) {
      if (entry.startsWith('meeting-recorder-permission-') && entry.endsWith('.jsonl')) {
        rmSync(join(logsDirectory, entry), { force: true })
      }
    }
  } catch {
    // A missing or unreadable logs folder is not worth failing startup over.
  }
}

async function readNativeMicrophonePermissionStatus(eventLogPath: string): Promise<string | null> {
  try {
    const content = await readFile(eventLogPath, 'utf-8')
    let nativeStatus: string | null = null
    for (const line of content.split(/\r?\n/)) {
      const event = parseNativeRecorderEvent(line.trim())
      if (event?.type === 'diagnostic' && event.stage === 'microphone_permission_status') {
        nativeStatus = typeof event.status === 'string' ? event.status : null
      }
    }
    return nativeStatus
  } catch {
    return null
  }
}

function spawnNativePermissionProcess(
  action: 'status' | 'request',
  eventLogPath: string
): Promise<number | null> {
  const recorderArgs = ['--microphone-permission', action, '--event-log', eventLogPath]
  // Reading the status never prompts, so the signed helper binary runs directly:
  // no LaunchServices, no focus steal, and no reuse of a running instance.
  // A request goes through the app bundle so macOS attributes the prompt to
  // Maek Note Recorder instead of to the Electron process.
  // A running recording already owns the bundle, and `open` would activate that
  // instance instead of starting a new one with these arguments.
  const launchThroughAppBundle =
    action === 'request' &&
    nativeRecorderSessions.size === 0 &&
    shouldLaunchNativeRecorderThroughAppBundle()
  const timeoutMs =
    action === 'request'
      ? NATIVE_PERMISSION_REQUEST_TIMEOUT_MS
      : NATIVE_PERMISSION_STATUS_TIMEOUT_MS

  return new Promise((resolveExit, rejectExit) => {
    const child = launchThroughAppBundle
      ? spawn(
          '/usr/bin/open',
          ['-W', getNativeRecorderAppBundlePath(), '--args', ...recorderArgs],
          { stdio: 'ignore' }
        )
      : spawn(getAvailableNativeRecorderBinaryPath(), recorderArgs, { stdio: 'ignore' })

    const timer = setTimeout(() => {
      logRecordingDiagnostic('native recorder permission command timed out', { action, timeoutMs })
      child.kill('SIGKILL')
    }, timeoutMs)
    timer.unref()

    child.on('error', (error) => {
      clearTimeout(timer)
      rejectExit(error)
    })
    child.on('exit', (code) => {
      clearTimeout(timer)
      resolveExit(code)
    })
  })
}

async function executeNativeMicrophonePermissionCommand(
  action: 'status' | 'request'
): Promise<MeetingRecordingPermissionStatus | null> {
  if (!existsSync(getAvailableNativeRecorderBinaryPath())) return null

  const eventLogPath = createPermissionEventLogPath(action)
  writeFileSync(eventLogPath, '', 'utf-8')
  try {
    const exitCode = await spawnNativePermissionProcess(action, eventLogPath)
    const nativeStatus = await readNativeMicrophonePermissionStatus(eventLogPath)
    if (nativeStatus) return mapNativeMicrophonePermissionStatus(nativeStatus)
    logRecordingDiagnostic('native recorder permission command reported no status', {
      action,
      exitCode
    })
    return 'unknown'
  } finally {
    rmSync(eventLogPath, { force: true })
  }
}

/** Returns null when the recorder helper is not installed. */
async function runNativeMicrophonePermissionCommand(
  action: 'status' | 'request'
): Promise<MeetingRecordingPermissionStatus | null> {
  if (process.platform !== 'darwin') return 'granted'

  if (action === 'status') {
    const cached = getCachedNativeMicrophoneStatus()
    if (cached) return cached
  }

  return runNativePermissionCommandExclusively(async () => {
    if (action === 'status') {
      const cached = getCachedNativeMicrophoneStatus()
      if (cached) return cached
    }

    const status = await executeNativeMicrophonePermissionCommand(action)
    cachedNativeMicrophoneStatus =
      status && status !== 'unknown' ? { status, readAt: Date.now() } : null
    return status
  })
}

async function getRecordingPermissionsAsync(): Promise<MeetingRecordingPermissions> {
  const permissions = getRecordingPermissions()
  const nativeMicrophoneStatus = await runNativeMicrophonePermissionCommand('status').catch(
    () => null
  )
  return nativeMicrophoneStatus
    ? { ...permissions, microphone: nativeMicrophoneStatus }
    : permissions
}

async function requestMicrophonePermission(): Promise<void> {
  if (process.platform !== 'darwin') return
  // Deliberately avoids systemPreferences.askForMediaAccess: that prompts for
  // the Electron app, while the recorder helper is the process that records.
  await runNativeMicrophonePermissionCommand('request').catch(() => null)
}

async function ensureMicrophonePermissionForRecording(
  source: MeetingRecordingSource
): Promise<void> {
  if (!sourceNeedsMicrophone(source) || process.platform !== 'darwin') return

  let status = await runNativeMicrophonePermissionCommand('status').catch(() => null)
  logRecordingDiagnostic('recorder microphone permission before start', { source, status })

  // A missing helper produces a clearer error when the recorder is spawned.
  if (status === null) return

  if (status === 'not-determined' || status === 'unknown') {
    status = await runNativeMicrophonePermissionCommand('request').catch(() => null)
    logRecordingDiagnostic('recorder microphone permission after request', { source, status })
  }

  if (status === 'granted') return
  if (status === 'denied' || status === 'restricted') {
    throw new Error(MICROPHONE_DENIED_MESSAGE)
  }
  throw new Error(MICROPHONE_UNCONFIRMED_MESSAGE)
}

async function openPermissionSettings(
  kind: MeetingRecordingPermissionSettingsRequest['kind']
): Promise<void> {
  if (process.platform !== 'darwin') return
  await shell.openExternal(
    kind === 'system-audio' ? SYSTEM_AUDIO_SETTINGS_URL : MICROPHONE_SETTINGS_URL
  )
}

function configureRecordingMediaPermissions(recordingWindow: BrowserWindow): void {
  const recordingSession = recordingWindow.webContents.session
  if (mediaPermissionHandlerSessions.has(recordingSession)) return

  recordingSession.setPermissionCheckHandler((webContents, permission) => {
    if (!isRecordingWebContents(webContents?.id)) return false
    return isRecordingPermission(permission)
  })
  recordingSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (!isRecordingWebContents(webContents.id)) {
      callback(false)
      return
    }

    callback(isRecordingPermission(permission))
  })
  // Use the OS picker when available. Without it, do not auto-select a display source.
  recordingSession.setDisplayMediaRequestHandler(
    (_, callback) => {
      callback({})
    },
    { useSystemPicker: true }
  )
  mediaPermissionHandlerSessions.add(recordingSession)
}

async function ensureMeetingOutputFolder(meetingFolderPath: string): Promise<void> {
  await mkdir(meetingFolderPath, { recursive: true })
  await mkdir(getRecordsRoot(meetingFolderPath), { recursive: true })
  const markerPath = join(meetingFolderPath, MEETING_MARKER_FILE)
  if (!existsSync(markerPath)) {
    await writeFile(
      markerPath,
      `${JSON.stringify({ version: 1, type: 'meeting' }, null, 2)}\n`,
      'utf-8'
    )
  }
}

async function getUniqueAudioPath(
  recordFolderPath: string,
  basenameWithoutExtension: string,
  extension: string
): Promise<string> {
  const safeExtension = extension.startsWith('.') ? extension : `.${extension}`
  let candidate = join(recordFolderPath, `${basenameWithoutExtension}${safeExtension}`)
  let counter = 2

  while (existsSync(candidate)) {
    candidate = join(recordFolderPath, `${basenameWithoutExtension}-${counter}${safeExtension}`)
    counter += 1
  }

  return candidate
}

async function writeTranscriptArtifact(
  status: MeetingRecordingStatus,
  transcriptionStatus?: MeetingTranscriptionStatus
): Promise<void> {
  if (!status.recordFolderPath) return
  if (!transcriptionStatus) {
    await writeRecordMeta(status.recordFolderPath, {
      name: status.recordName,
      source: status.source,
      durationMs: status.elapsedMs,
      mimeType: status.mimeType,
      audioPath: status.recordingPath,
      transcriptionState: null,
      capture: {
        engine: status.captureEngine === 'imported' ? 'imported' : 'macos-coreaudio-process-tap',
        source: status.source,
        durationMs: status.elapsedMs
      }
    })
    return
  }

  const artifactPath = join(status.recordFolderPath, 'transcript.raw.json')
  await writeFile(
    artifactPath,
    JSON.stringify(
      {
        version: 1,
        meetingTitle: status.meetingTitle,
        state: status.state,
        source: status.source,
        recordingPath: status.recordingPath,
        mimeType: status.mimeType,
        elapsedMs: status.elapsedMs,
        readyForTranscription: status.readyForTranscription,
        transcription: {
          state: transcriptionStatus.state,
          modelName: transcriptionStatus.modelName,
          progress: transcriptionStatus.progress,
          startedAt: transcriptionStatus.startedAt,
          completedAt: transcriptionStatus.completedAt,
          transcriptPath: transcriptionStatus.transcriptPath,
          error: transcriptionStatus.error
        },
        options: transcriptionStatus.options,
        warnings: transcriptionStatus.warnings ?? [],
        segments: transcriptionStatus?.segments ?? []
      },
      null,
      2
    ),
    'utf-8'
  )
  await writeRecordMeta(status.recordFolderPath, {
    name: status.recordName,
    source: status.source,
    durationMs: status.elapsedMs,
    mimeType: status.mimeType,
    audioPath: status.recordingPath,
    transcriptPath: transcriptionStatus?.transcriptPath ?? artifactPath,
    transcriptionState: transcriptionStatus?.state ?? null,
    capture: {
      engine: status.captureEngine === 'imported' ? 'imported' : 'macos-coreaudio-process-tap',
      source: status.source,
      durationMs: status.elapsedMs
    }
  })
}

function clearTranscriptionTimers(key: string): void {
  const timers = transcriptionTimers.get(key) ?? []
  for (const timer of timers) {
    clearTimeout(timer)
  }
  transcriptionTimers.delete(key)
}

function clampProgressValue(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

async function estimateSyntheticTranscriptionMs(
  status: MeetingRecordingStatus,
  options: MeetingTranscriptionStatus['options']
): Promise<number> {
  let audioDurationMs = status.elapsedMs

  if (audioDurationMs <= 0 && status.recordingPath) {
    try {
      const audioStats = await stat(status.recordingPath)
      audioDurationMs = Math.round(
        (audioStats.size / SYNTHETIC_IMPORTED_AUDIO_BYTES_PER_SECOND) * 1000
      )
    } catch {
      audioDurationMs = 0
    }
  }

  const baseAudioDurationMs = audioDurationMs > 0 ? audioDurationMs : 45_000
  const profileMultiplier =
    options?.resourceProfile === 'accuracy'
      ? 0.9
      : options?.resourceProfile === 'balanced'
        ? 0.65
        : 0.5
  const modelMultiplier = options?.model === 'large-v3-turbo' ? 1.25 : 1
  const estimatedMs = baseAudioDurationMs * profileMultiplier * modelMultiplier + 6_000

  return clampProgressValue(
    estimatedMs,
    SYNTHETIC_TRANSCRIPTION_MIN_MS,
    SYNTHETIC_TRANSCRIPTION_MAX_MS
  )
}

function scheduleSyntheticTranscriptionProgress(
  status: MeetingTranscriptionStatus,
  estimatedMs: number
): void {
  const key = getStatusKey(status)
  const startedAt = Date.now()
  const startProgress = clampProgressValue(
    status.progress,
    15,
    SYNTHETIC_TRANSCRIPTION_PROGRESS_CAP
  )
  const timer = setInterval(() => {
    const current = transcriptionStatuses.get(key)
    if (!current || current.state !== 'transcribing') {
      clearTranscriptionTimers(key)
      return
    }

    const elapsedRatio = clampProgressValue((Date.now() - startedAt) / estimatedMs, 0, 1)
    const nextProgress = Math.floor(
      startProgress + (SYNTHETIC_TRANSCRIPTION_PROGRESS_CAP - startProgress) * elapsedRatio
    )

    if (nextProgress > current.progress) {
      updateTranscriptionStatus({
        ...current,
        progress: nextProgress
      })
    }
  }, 1000)

  transcriptionTimers.set(key, [timer])
}

function formatTranscriptSegmentsForNote(segments: MeetingTranscriptionSegment[]): string {
  return segments
    .map((segment) => {
      const startSeconds = Math.floor(segment.startMs / 1000)
      const minutes = Math.floor(startSeconds / 60)
      const seconds = startSeconds % 60
      const timestamp = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
      return `- [${timestamp}] ${segment.text}`
    })
    .join('\n')
}

async function writeTranscriptSegmentsToNote(
  meetingFolderPath: string,
  segments: MeetingTranscriptionSegment[]
): Promise<void> {
  const notePath = join(meetingFolderPath, 'note.md')
  if (!existsSync(notePath)) return

  const noteContent = await readFile(notePath, 'utf-8')
  if (!noteContent.includes('No transcript yet.')) return

  const transcriptText = formatTranscriptSegmentsForNote(segments)
  await writeFile(notePath, noteContent.replace('No transcript yet.', transcriptText), 'utf-8')
}

function createTranscriptBackupPath(recordFolderPath: string): string {
  const timestamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, '')
  return join(recordFolderPath, `transcript.previous-${timestamp}.json`)
}

async function archiveExistingTranscript(recordFolderPath: string): Promise<void> {
  const transcriptPath = join(recordFolderPath, 'transcript.raw.json')
  if (!existsSync(transcriptPath)) return
  await copyFile(transcriptPath, createTranscriptBackupPath(recordFolderPath))
}

function scheduleTranscriptionCompletion(initialStatus: MeetingTranscriptionStatus): void {
  const key = getStatusKey(initialStatus)
  clearTranscriptionTimers(key)
  const timers: Array<ReturnType<typeof setTimeout>> = []

  timers.push(
    setTimeout(() => {
      const current = transcriptionStatuses.get(key)
      if (!current || current.state !== 'queued') return
      updateTranscriptionStatus({
        ...current,
        state: 'transcribing',
        progress: 15
      })
    }, 100)
  )

  transcriptionTimers.set(key, timers)
  void completeWhisperTranscription(initialStatus)
}

function getTranscriptionErrorMessage(error: unknown): string {
  if (error instanceof WhisperTranscriptionError) return error.message
  if (error instanceof Error) return error.message
  return 'Whisper transcription failed'
}

async function completeWhisperTranscription(
  initialStatus: MeetingTranscriptionStatus
): Promise<void> {
  const key = getStatusKey(initialStatus)
  const current = transcriptionStatuses.get(key)
  if (!current || !hasActiveTranscription(current)) return

  const recordingStatus = getStatusForRequest({
    meetingFolderPath: initialStatus.meetingFolderPath,
    recordFolderPath: initialStatus.recordFolderPath ?? undefined
  })
  if (!recordingStatus || !recordingStatus.recordingPath) {
    updateTranscriptionStatus({
      ...current,
      state: 'error',
      progress: 0,
      completedAt: Date.now(),
      warnings: [],
      error: 'Recording audio is not available for transcription'
    })
    return
  }

  if (!recordingStatus.recordFolderPath) return
  const transcriptPath = join(recordingStatus.recordFolderPath, 'transcript.raw.json')

  try {
    const running = updateTranscriptionStatus({
      ...current,
      state: 'transcribing',
      progress: Math.max(current.progress, 15)
    })
    const estimatedProgressMs = await estimateSyntheticTranscriptionMs(
      recordingStatus,
      initialStatus.options
    )
    scheduleSyntheticTranscriptionProgress(running, estimatedProgressMs)

    const result = await meetingTranscriptionService.transcribeAudio({
      jobId: key,
      audioPath: recordingStatus.recordingPath,
      options: {
        model: 'small',
        resourceProfile: 'low-memory',
        ...initialStatus.options
      }
    })

    const latest = transcriptionStatuses.get(key)
    if (!latest || !hasActiveTranscription(latest)) return

    clearTranscriptionTimers(key)
    const completed = updateTranscriptionStatus({
      ...running,
      state: 'completed',
      modelName: result.modelName,
      progress: 100,
      completedAt: Date.now(),
      transcriptPath,
      segments: result.segments,
      warnings: result.warnings,
      error: null
    })
    await writeTranscriptArtifact(recordingStatus, completed)
    await writeTranscriptSegmentsToNote(recordingStatus.meetingFolderPath, result.segments)
  } catch (error) {
    const latest = transcriptionStatuses.get(key)
    if (!latest || !hasActiveTranscription(latest)) return

    clearTranscriptionTimers(key)
    const failed = updateTranscriptionStatus({
      ...latest,
      state: 'error',
      progress: 0,
      completedAt: Date.now(),
      transcriptPath: null,
      segments: [],
      warnings: [],
      error: getTranscriptionErrorMessage(error)
    })
    await writeTranscriptArtifact(recordingStatus, failed)
  }
}

function isPathInsideFolder(folderPath: string, filePath: string): boolean {
  const relativePath = relative(resolve(folderPath), resolve(filePath))
  return relativePath.length > 0 && !relativePath.startsWith('..') && !relativePath.startsWith('/')
}

async function hasUsableRecordingPath(
  meetingFolderPath: string,
  recordingPath: string | null
): Promise<boolean> {
  if (!recordingPath) return false
  if (!isPathInsideFolder(meetingFolderPath, recordingPath)) return false

  try {
    const recordingStats = await stat(recordingPath)
    return recordingStats.isFile() && recordingStats.size > 0
  } catch {
    return false
  }
}

async function ensureNonEmptyAudioFile(filePath: string, errorMessage: string): Promise<void> {
  const audioStats = await stat(filePath)
  if (!audioStats.isFile() || audioStats.size === 0) {
    throw new Error(errorMessage)
  }
}

function assertNativeRecordingSupported(source: MeetingRecordingSource): void {
  if (process.platform !== 'darwin') {
    throw new Error('Native meeting recording is available on macOS only')
  }

  if (source === 'system' || source === 'microphone-system') {
    const darwinMajorMinor = release()
      .split('.')
      .slice(0, 2)
      .map((value) => Number.parseInt(value, 10))
    const [major, minor] = darwinMajorMinor
    if (!major || major < 23 || (major === 23 && (minor ?? 0) < 4)) {
      throw new Error('System audio recording requires macOS 14.4 or later')
    }
  }
}

function getNativeRecorderBinaryPath(): string {
  return join(getNativeRecorderAppBundlePath(), 'Contents', 'MacOS', 'maeknote-recorder')
}

function getNativeRecorderAppBundlePath(): string {
  const appBundleRelativePath = join('native', 'darwin', 'MaekNoteRecorder.app')

  if (app.isPackaged) {
    return join(process.resourcesPath, appBundleRelativePath)
  }

  return join(process.cwd(), 'resources', appBundleRelativePath)
}

function getLegacyNativeRecorderBinaryPath(): string {
  return join(process.cwd(), 'resources', 'native', 'darwin', 'maeknote-recorder')
}

function getAvailableNativeRecorderBinaryPath(): string {
  const appBundleBinaryPath = getNativeRecorderBinaryPath()
  if (existsSync(appBundleBinaryPath)) return appBundleBinaryPath
  return getLegacyNativeRecorderBinaryPath()
}

function shouldLaunchNativeRecorderThroughAppBundle(): boolean {
  return process.platform === 'darwin' && existsSync(getNativeRecorderAppBundlePath())
}

function writeNativeRecorderCommand(session: NativeRecorderSession, type: string): void {
  if (session.process.killed) return
  appendFileSync(session.commandFilePath, `${JSON.stringify({ type })}\n`, 'utf-8')
}

function parseNativeRecorderEvent(line: string): NativeRecorderEvent | null {
  try {
    const event = JSON.parse(line) as NativeRecorderEvent
    return typeof event.type === 'string' ? event : null
  } catch {
    return null
  }
}

async function drainNativeRecorderEventLog(session: NativeRecorderSession): Promise<void> {
  const content = await readFile(session.eventLogPath, 'utf-8')
  if (content.length <= session.eventLogOffset) return

  const nextContent = content.slice(session.eventLogOffset)
  session.eventLogOffset = content.length
  const lines = nextContent.split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const event = parseNativeRecorderEvent(trimmed)
    if (event) {
      if (event.type !== 'levels' && event.type !== 'recording') {
        logRecordingDiagnostic('native recorder file event', { key: session.key, event })
      }
      handleNativeRecorderEvent(session, event)
    } else {
      logRecordingDiagnostic('native recorder file non-json', { key: session.key, line: trimmed })
    }
  }
}

async function handleNativeRecorderStopped(
  session: NativeRecorderSession,
  event: Extract<NativeRecorderEvent, { type: 'stopped' }>
): Promise<void> {
  if (session.stopped) return
  session.stopped = true
  nativeRecorderSessions.delete(session.key)
  if (session.eventPollTimer) clearInterval(session.eventPollTimer)
  logRecordingDiagnostic('native recorder stopped event', {
    key: session.key,
    audioPath: event.audioPath,
    durationMs: event.durationMs,
    mimeType: event.mimeType
  })

  await ensureNonEmptyAudioFile(event.audioPath, 'Native recorder produced an empty audio file')
  const current = recordingStatuses.get(session.key)
  if (!current) throw new Error('Recording status not found')

  const stopped: MeetingRecordingStatus = {
    ...current,
    state: 'stopped',
    pausedAt: null,
    elapsedMs: event.durationMs,
    recordingPath: event.audioPath,
    mimeType: event.mimeType,
    readyForTranscription: true,
    error: null
  }
  await writeRecordMeta(session.recordFolderPath, {
    name: stopped.recordName,
    source: stopped.source,
    durationMs: stopped.elapsedMs,
    mimeType: stopped.mimeType,
    audioPath: stopped.recordingPath,
    transcriptionState: null,
    capture: {
      engine: 'macos-coreaudio-process-tap',
      sampleRate: session.sampleRate ?? undefined,
      channels: session.channels ?? undefined,
      source: stopped.source,
      durationMs: stopped.elapsedMs
    }
  })

  const nextRecordFolderPath = await renameRecordFolderForName(
    stopped.meetingFolderPath,
    session.recordFolderPath,
    stopped.recordName
  )
  const finalStatus = updateRecordIdentity(
    session.recordFolderPath,
    remapRecordingStatusFolder(stopped, nextRecordFolderPath)
  )
  session.resolveStop(finalStatus)
}

function handleNativeRecorderEvent(
  session: NativeRecorderSession,
  event: NativeRecorderEvent
): void {
  const current = recordingStatuses.get(session.key)
  if (!current) return

  if (event.type === 'ready') {
    logRecordingDiagnostic('native recorder ready', {
      key: session.key,
      sampleRate: event.sampleRate,
      channels: event.channels
    })
    session.sampleRate = event.sampleRate
    session.channels = event.channels
    return
  }

  if (event.type === 'levels') {
    updateStatus({
      ...current,
      micLevel: Math.max(0, Math.min(1, event.mic ?? current.micLevel ?? 0)),
      systemLevel: Math.max(0, Math.min(1, event.system ?? current.systemLevel ?? 0))
    })
    return
  }

  if (event.type === 'recording') {
    updateStatus({
      ...current,
      elapsedMs: event.elapsedMs
    })
    return
  }

  if (event.type === 'warning') {
    logRecordingDiagnostic('native recorder warning', {
      key: session.key,
      code: event.code,
      message: event.message
    })
    const warnings = current.warnings ?? []
    const exists = warnings.some((warning) => warning.code === event.code)
    updateStatus({
      ...current,
      warnings: exists ? warnings : [...warnings, { code: event.code, message: event.message }]
    })
    return
  }

  if (event.type === 'diagnostic') {
    logRecordingDiagnostic('native recorder diagnostic', {
      key: session.key,
      ...event
    })
    return
  }

  if (event.type === 'error') {
    logRecordingDiagnostic('native recorder error event', {
      key: session.key,
      code: event.code,
      message: event.message
    })
    session.stopped = true
    if (session.eventPollTimer) clearInterval(session.eventPollTimer)
    const failed = updateStatus({
      ...current,
      state: 'error',
      pausedAt: null,
      elapsedMs: getFailureElapsedMs(current),
      readyForTranscription: false,
      error: event.message
    })
    nativeRecorderSessions.delete(session.key)
    session.rejectStop(new Error(failed.error ?? 'Native recorder failed'))
    return
  }

  void handleNativeRecorderStopped(session, event).catch((error) => {
    nativeRecorderSessions.delete(session.key)
    session.rejectStop(error instanceof Error ? error : new Error('Failed to finalize recording'))
  })
}

function startNativeRecorder(status: MeetingRecordingStatus): NativeRecorderSession {
  if (!status.recordFolderPath || !status.source || status.source === 'imported') {
    throw new Error('Native recorder requires a record folder and recording source')
  }
  assertNativeRecordingSupported(status.source)

  const key = getStatusKey(status)
  const existing = nativeRecorderSessions.get(key)
  if (existing && !existing.stopped) {
    throw new Error('Native recorder is already running')
  }

  const recorderPath = getAvailableNativeRecorderBinaryPath()
  if (!existsSync(recorderPath)) {
    logRecordingDiagnostic('native recorder missing', { recorderPath, source: status.source })
    throw new Error(`Native recorder helper is missing at ${recorderPath}`)
  }

  let resolveStop!: (status: MeetingRecordingStatus) => void
  let rejectStop!: (error: Error) => void
  const stopPromise = new Promise<MeetingRecordingStatus>((resolve, reject) => {
    resolveStop = resolve
    rejectStop = reject
  })
  stopPromise.catch(() => undefined)
  const commandFilePath = join(status.recordFolderPath, 'recorder.commands.jsonl')
  const eventLogPath = join(status.recordFolderPath, 'recorder.events.jsonl')
  writeFileSync(commandFilePath, '', 'utf-8')
  writeFileSync(eventLogPath, '', 'utf-8')
  const recorderArgs = [
    '--record-folder',
    status.recordFolderPath,
    '--source',
    status.source,
    '--format',
    'm4a',
    '--event-log',
    eventLogPath,
    '--command-file',
    commandFilePath
  ]
  const launchRecorderThroughAppBundle = shouldLaunchNativeRecorderThroughAppBundle()
  const child = launchRecorderThroughAppBundle
    ? spawn('/usr/bin/open', ['-W', getNativeRecorderAppBundlePath(), '--args', ...recorderArgs], {
        stdio: 'ignore'
      })
    : spawn(recorderPath, recorderArgs, { stdio: 'ignore' })
  logRecordingDiagnostic('native recorder spawned', {
    key,
    pid: child.pid,
    source: status.source,
    recorderPath,
    appBundlePath: launchRecorderThroughAppBundle ? getNativeRecorderAppBundlePath() : null,
    launchedThroughAppBundle: launchRecorderThroughAppBundle,
    recordFolderPath: status.recordFolderPath,
    commandFilePath,
    eventLogPath,
    appName: app.getName(),
    appPath: app.getAppPath(),
    execPath: process.execPath,
    packaged: app.isPackaged
  })
  const session: NativeRecorderSession = {
    process: child,
    key,
    recordFolderPath: status.recordFolderPath,
    commandFilePath,
    eventLogPath,
    eventLogOffset: 0,
    eventPollTimer: null,
    sampleRate: null,
    channels: null,
    stopPromise,
    resolveStop,
    rejectStop,
    stopped: false,
    launchedThroughAppBundle: launchRecorderThroughAppBundle
  }
  nativeRecorderSessions.set(key, session)

  session.eventPollTimer = setInterval(() => {
    void drainNativeRecorderEventLog(session).catch((error) => {
      logRecordingDiagnostic('native recorder event log read failed', {
        key,
        message: error instanceof Error ? error.message : String(error)
      })
    })
  }, 100)

  child.on('error', (error) => {
    if (session.eventPollTimer) clearInterval(session.eventPollTimer)
    logRecordingDiagnostic('native recorder process error', { key, message: error.message })
    nativeRecorderSessions.delete(key)
    const current = recordingStatuses.get(key)
    if (current) {
      updateStatus({
        ...current,
        state: 'error',
        pausedAt: null,
        elapsedMs: getFailureElapsedMs(current),
        readyForTranscription: false,
        error: error.message
      })
    }
    rejectStop(error)
  })

  child.on('exit', (code, signal) => {
    logRecordingDiagnostic('native recorder exited', {
      key,
      code,
      signal,
      stopped: session.stopped
    })
    if (session.stopped) return
    if (session.eventPollTimer) clearInterval(session.eventPollTimer)
    void drainNativeRecorderEventLog(session)
      .catch((error) => {
        logRecordingDiagnostic('native recorder final event drain failed', {
          key,
          message: error instanceof Error ? error.message : String(error)
        })
      })
      .finally(() => {
        if (session.stopped) return
        nativeRecorderSessions.delete(key)
        const message =
          signal === 'SIGTERM'
            ? 'Native recorder was cancelled'
            : `Native recorder exited before finalizing audio${code === null ? '' : ` (${code})`}`
        const current = recordingStatuses.get(key)
        if (current) {
          updateStatus({
            ...current,
            state: 'error',
            pausedAt: null,
            elapsedMs: getFailureElapsedMs(current),
            readyForTranscription: false,
            error: message
          })
        }
        rejectStop(new Error(message))
      })
  })

  return session
}

function stopNativeRecorder(req: MeetingRecordingControlRequest): Promise<MeetingRecordingStatus> {
  const session = findNativeRecorderSession(req)
  if (!session) {
    return Promise.reject(new Error('Native recorder session not found'))
  }
  writeNativeRecorderCommand(session, 'stop')
  return session.stopPromise
}

function cancelNativeRecorder(req: MeetingRecordingControlRequest): void {
  const session = findNativeRecorderSession(req)
  if (!session) return
  writeNativeRecorderCommand(session, 'cancel')
  if (!session.launchedThroughAppBundle) {
    session.process.kill('SIGTERM')
  }
  if (session.eventPollTimer) clearInterval(session.eventPollTimer)
  nativeRecorderSessions.delete(session.key)
}

function findNativeRecorderSession(
  req: MeetingRecordingControlRequest
): NativeRecorderSession | null {
  const exact = nativeRecorderSessions.get(getStatusKey(req))
  if (exact) return exact

  if (req.recordFolderPath) return null
  for (const session of nativeRecorderSessions.values()) {
    const status = recordingStatuses.get(session.key)
    if (status?.meetingFolderPath === req.meetingFolderPath) return session
  }
  return null
}

function bufferToArrayBuffer(buffer: Buffer): ArrayBuffer {
  const output = new Uint8Array(buffer.byteLength)
  output.set(buffer)
  return output.buffer
}

function getAudioMimeTypeFromPath(filePath: string): string | null {
  const extension = extname(filePath).toLowerCase()
  if (extension === '.webm') return 'audio/webm'
  if (extension === '.mp4' || extension === '.m4a') return 'audio/mp4'
  if (extension === '.ogg') return 'audio/ogg'
  if (extension === '.wav') return 'audio/wav'
  if (extension === '.mp3') return 'audio/mpeg'
  if (extension === '.aac') return 'audio/aac'
  return null
}

async function getRecordingAudioSource(
  req: MeetingRecordingAudioSourceRequest
): Promise<MeetingRecordingAudioSourceResult> {
  if (!isPathInsideFolder(req.meetingFolderPath, req.recordingPath)) {
    return { success: false, error: 'Recording file is outside this meeting' }
  }

  const extension = extname(req.recordingPath).toLowerCase()
  if (!RECORDING_EXTENSIONS.has(extension)) {
    return { success: false, error: 'Unsupported recording file type' }
  }

  const audioStats = await stat(req.recordingPath)
  if (!audioStats.isFile() || audioStats.size === 0) {
    return { success: false, error: 'Recording file is empty' }
  }

  const bytes = await readFile(req.recordingPath)
  return {
    success: true,
    audio: {
      bytes: bufferToArrayBuffer(bytes),
      mime: getAudioMimeTypeFromPath(req.recordingPath),
      sizeBytes: bytes.byteLength
    }
  }
}

async function deleteRecord(req: MeetingRecordDeleteRequest): Promise<void> {
  const recordsRoot = getRecordsRoot(req.meetingFolderPath)
  if (!isPathInsideFolder(recordsRoot, req.recordFolderPath)) {
    throw new Error('Record folder is outside this meeting')
  }

  const record = await getRecordSummary(req.recordFolderPath)
  if (!record) {
    throw new Error('Record not found')
  }

  const key = getStatusKey(req)
  const recordingStatus = recordingStatuses.get(key) ?? null
  if (hasActiveRecording(recordingStatus)) {
    throw new Error('Stop the recording before deleting this item')
  }

  const transcriptionStatus = transcriptionStatuses.get(key) ?? null
  if (hasActiveTranscription(transcriptionStatus)) {
    throw new Error('Cancel transcription before deleting this item')
  }

  const existingWindow = recordingWindows.get(key)
  if (existingWindow && !existingWindow.isDestroyed()) {
    existingWindow.close()
  }

  clearTranscriptionTimers(key)
  recordingStatuses.delete(key)
  transcriptionStatuses.delete(key)
  await shell.trashItem(req.recordFolderPath)
}

function createRecordingWindow(
  req: MeetingRecordingRequest,
  options: RegisterMeetingNotesHandlersOptions
): BrowserWindow {
  const recordingWindow = new BrowserWindow({
    width: 400,
    height: 430,
    minWidth: 320,
    minHeight: 360,
    show: false,
    autoHideMenuBar: true,
    title: `${req.meetingTitle} Recording`,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 15 },
    backgroundColor: '#00000000',
    transparent: true,
    hasShadow: true,
    vibrancy: 'under-window',
    visualEffectState: 'active',
    webPreferences: {
      preload: options.preloadPath,
      partition: 'persist:meeting-notes-recording',
      sandbox: false
    }
  })

  const windowId = recordingWindow.webContents.id
  recordingWindowContexts.set(windowId, {
    meetingFolderPath: req.meetingFolderPath,
    meetingTitle: req.meetingTitle,
    recordFolderPath: req.recordFolderPath ?? null
  })
  configureRecordingMediaPermissions(recordingWindow)

  recordingWindow.on('closed', () => {
    recordingWindows.delete(getStatusKey(req))
    recordingWindowContexts.delete(windowId)
  })

  recordingWindow.on('ready-to-show', () => {
    recordingWindow.show()
  })

  if (is.dev && options.rendererDevUrl) {
    recordingWindow.loadURL(`${options.rendererDevUrl}?meetingRecording=1`)
  } else {
    recordingWindow.loadFile(options.rendererHtmlPath, { query: { meetingRecording: '1' } })
  }

  recordingWindows.set(getStatusKey(req), recordingWindow)
  return recordingWindow
}

export function registerMeetingNotesHandlers(
  ipcMain: IpcMain,
  options: RegisterMeetingNotesHandlersOptions
): void {
  if (!modelStatusListenerRegistered) {
    meetingNotesModelManager.on('status-changed', broadcastModelStatus)
    modelStatusListenerRegistered = true
    cleanupLegacyPermissionEventLogs()
  }

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.GET_RECORDING_WINDOW_CONTEXT,
    (event): GetRecordingWindowContextResult => {
      try {
        return {
          success: true,
          context: recordingWindowContexts.get(event.sender.id) ?? null
        }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to get recording window context'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.OPEN_RECORDING_WINDOW,
    async (_, req: MeetingRecordingRequest): Promise<MeetingNotesResult> => {
      try {
        if (!existsSync(req.meetingFolderPath)) {
          return { success: false, error: 'Meeting folder does not exist' }
        }

        const existing = recordingWindows.get(getStatusKey(req))
        if (existing && !existing.isDestroyed()) {
          existing.focus()
          return { success: true }
        }

        if (req.recordFolderPath) {
          const record = await getRecordSummary(req.recordFolderPath)
          getStatus({
            ...req,
            recordFolderPath: req.recordFolderPath
          })
          if (record?.audioPath) {
            updateStatus({
              ...getStatus(req),
              recordName: record.name,
              state: 'stopped',
              source: record.source,
              elapsedMs: record.durationMs,
              recordingPath: record.audioPath,
              mimeType: null,
              readyForTranscription: true,
              error: null
            })
          }
        } else {
          getStatus(req)
        }
        createRecordingWindow(req, options)
        return { success: true }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to open recording window'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.SET_RECORDING_WINDOW_MODE,
    (event, req: MeetingRecordingWindowModeRequest): MeetingNotesResult => {
      try {
        const window = BrowserWindow.fromWebContents(event.sender)
        if (!window || window.isDestroyed()) return { success: false, error: 'Window not found' }

        if (req.mode === 'compact') {
          window.setMinimumSize(440, 82)
          window.setSize(480, 92, true)
          window.setWindowButtonPosition({ x: 14, y: 39 })
        } else {
          window.setMinimumSize(320, 360)
          window.setSize(400, 430, true)
          window.setWindowButtonPosition({ x: 14, y: 15 })
        }
        return { success: true }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to resize recording window'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.GET_RECORDING_PERMISSIONS,
    async (): Promise<RecordingPermissionsResult> => {
      try {
        return { success: true, permissions: await getRecordingPermissionsAsync() }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to get recording permissions'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.REQUEST_RECORDING_PERMISSIONS,
    async (): Promise<RecordingPermissionsResult> => {
      try {
        await requestMicrophonePermission()
        return { success: true, permissions: await getRecordingPermissionsAsync() }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to request recording permissions'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.OPEN_RECORDING_PERMISSION_SETTINGS,
    async (_, req: MeetingRecordingPermissionSettingsRequest): Promise<MeetingNotesResult> => {
      try {
        await openPermissionSettings(req.kind)
        return { success: true }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to open permission settings'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.IMPORT_AUDIO,
    async (_, req: MeetingRecordingRequest): Promise<ImportAudioResult> => {
      try {
        const existingStatus = getStatus(req)
        if (hasActiveRecording(existingStatus)) {
          return { success: false, error: 'Stop the current recording before importing audio' }
        }

        const result = await dialog.showOpenDialog({
          properties: ['openFile'],
          title: 'Import audio',
          filters: [
            { name: 'Audio', extensions: ['m4a', 'mp3', 'wav', 'aac', 'flac', 'ogg', 'webm'] }
          ]
        })

        if (result.canceled || result.filePaths.length === 0) {
          return { success: false, error: 'cancelled', cancelled: true }
        }

        await ensureMeetingOutputFolder(req.meetingFolderPath)
        const sourcePath = result.filePaths[0]
        const sourceStats = await stat(sourcePath)
        if (sourceStats.size === 0) {
          return { success: false, error: 'Imported audio file is empty' }
        }

        const recordName = basename(sourcePath, extname(sourcePath)) || 'Imported recording'
        const recordFolderPath =
          req.recordFolderPath ?? (await createRecordFolder(req.meetingFolderPath, recordName))
        const sourceExtension = extname(sourcePath) || '.m4a'
        const recordingPath = await getUniqueAudioPath(recordFolderPath, 'audio', sourceExtension)
        await copyFile(sourcePath, recordingPath)
        await ensureNonEmptyAudioFile(recordingPath, 'Imported audio copy is empty')

        const status = updateStatus({
          ...existingStatus,
          recordFolderPath,
          recordName,
          state: 'imported',
          source: 'imported',
          startedAt: null,
          pausedAt: null,
          elapsedMs: 0,
          recordingPath,
          mimeType: null,
          readyForTranscription: true,
          micLevel: 0,
          systemLevel: 0,
          warnings: [],
          captureEngine: 'imported',
          error: null
        })
        await writeTranscriptArtifact(status)
        const nextRecordFolderPath = await renameRecordFolderForName(
          status.meetingFolderPath,
          recordFolderPath,
          recordName
        )
        const finalStatus = updateRecordIdentity(
          recordFolderPath,
          remapRecordingStatusFolder(status, nextRecordFolderPath)
        )
        return { success: true, status: finalStatus }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to import audio'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.START_RECORDING,
    async (_, req: MeetingRecordingStartRequest): Promise<RecordingStatusResult> => {
      try {
        logRecordingDiagnostic('start recording request received', {
          meetingFolderPath: req.meetingFolderPath,
          recordFolderPath: req.recordFolderPath ?? null,
          source: req.source
        })
        await ensureMeetingOutputFolder(req.meetingFolderPath)
        logRecordingDiagnostic('meeting output folder ready', {
          meetingFolderPath: req.meetingFolderPath,
          recordsRoot: getRecordsRoot(req.meetingFolderPath)
        })
        await ensureMicrophonePermissionForRecording(req.source)
        const recordFolderPath =
          req.recordFolderPath ?? (await createRecordFolder(req.meetingFolderPath, 'Recording'))
        logRecordingDiagnostic('record folder ready', {
          meetingFolderPath: req.meetingFolderPath,
          recordFolderPath,
          source: req.source
        })
        const existingStatus = getStatus({
          meetingFolderPath: req.meetingFolderPath,
          meetingTitle: basename(req.meetingFolderPath),
          recordFolderPath
        })
        if (hasActiveRecording(existingStatus)) {
          logRecordingDiagnostic('start recording blocked by active status', {
            recordFolderPath,
            state: existingStatus.state
          })
          return { success: false, error: 'Recording is already in progress' }
        }

        const status = updateStatus({
          ...existingStatus,
          recordFolderPath,
          recordName:
            existingStatus.recordName === 'New recording' ? 'Recording' : existingStatus.recordName,
          state: 'recording',
          source: req.source,
          startedAt: Date.now(),
          pausedAt: null,
          elapsedMs: 0,
          recordingPath: null,
          mimeType: 'audio/mp4',
          readyForTranscription: false,
          micLevel: 0,
          systemLevel: 0,
          warnings: [],
          captureEngine: 'macos-native',
          error: null
        })
        logRecordingDiagnostic('recording status set before native spawn', {
          recordFolderPath,
          state: status.state,
          source: status.source,
          captureEngine: status.captureEngine,
          recorderPath: getAvailableNativeRecorderBinaryPath(),
          recorderExists: existsSync(getAvailableNativeRecorderBinaryPath())
        })
        startNativeRecorder(status)
        return { success: true, status }
      } catch (error) {
        logRecordingDiagnostic('start recording failed', {
          source: req.source,
          message: error instanceof Error ? error.message : String(error)
        })
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to start recording'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.PAUSE_RECORDING,
    (_, req: MeetingRecordingControlRequest): RecordingStatusResult => {
      const status = getStatusForRequest(req)
      if (!status) return { success: false, error: 'Recording status not found' }
      if (status.state !== 'recording') return { success: true, status }
      const session = nativeRecorderSessions.get(getStatusKey(req))
      if (session) writeNativeRecorderCommand(session, 'pause')

      return {
        success: true,
        status: updateStatus({
          ...status,
          state: 'paused',
          pausedAt: Date.now(),
          elapsedMs: status.startedAt ? Date.now() - status.startedAt : status.elapsedMs
        })
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.RESUME_RECORDING,
    (_, req: MeetingRecordingControlRequest): RecordingStatusResult => {
      const status = getStatusForRequest(req)
      if (!status) return { success: false, error: 'Recording status not found' }
      if (status.state !== 'paused') return { success: true, status }
      const session = nativeRecorderSessions.get(getStatusKey(req))
      if (session) writeNativeRecorderCommand(session, 'resume')

      return {
        success: true,
        status: updateStatus({
          ...status,
          state: 'recording',
          startedAt: Date.now() - status.elapsedMs,
          pausedAt: null
        })
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.STOP_RECORDING,
    async (_, req: MeetingRecordingControlRequest): Promise<RecordingStatusResult> => {
      try {
        const status = getStatusForRequest(req)
        if (!status) return { success: false, error: 'Recording status not found' }
        if (hasActiveRecording(status)) {
          return { success: true, status: await stopNativeRecorder(req) }
        }

        return { success: true, status }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to stop recording'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.SAVE_RECORDING,
    async (_, req: MeetingRecordingSaveRequest): Promise<RecordingStatusResult> => {
      const existing = getStatusForRequest(req)
      return {
        success: false,
        error: existing
          ? 'Native recorder writes directly to disk; use stopRecording to finalize audio'
          : 'Recording status not found'
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.FAIL_RECORDING,
    async (_, req: MeetingRecordingFailRequest): Promise<RecordingStatusResult> => {
      try {
        const existing = getStatusForRequest(req)
        if (!existing) return { success: false, error: 'Recording status not found' }
        cancelNativeRecorder(req)

        const readyForTranscription = await hasUsableRecordingPath(
          existing.meetingFolderPath,
          existing.recordingPath
        )

        const failed = updateStatus({
          ...existing,
          state: 'error',
          pausedAt: null,
          elapsedMs: getFailureElapsedMs(existing),
          readyForTranscription,
          error: req.error
        })
        await ensureMeetingOutputFolder(req.meetingFolderPath)
        await writeTranscriptArtifact(failed)
        return { success: true, status: failed }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to mark recording error'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.GET_TRANSCRIPTION_STATUS,
    async (_, req: MeetingTranscriptionRequest): Promise<TranscriptionStatusResult> => {
      try {
        const key = getStatusKey(req)
        const active = transcriptionStatuses.get(key)
        if (active && hasActiveTranscription(active)) return { success: true, status: active }
        const stored = await getStoredTranscriptionStatus(req)
        if (stored) {
          updateTranscriptionStatus(stored)
          return { success: true, status: stored }
        }
        return { success: true, status: getTranscriptionStatus(req) }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to get transcription status'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.GET_MODEL_CATALOG,
    async (): Promise<MeetingModelCatalogResult> => {
      try {
        return { success: true, catalog: meetingNotesModelManager.getCatalog() }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to get model catalog'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.GET_MODEL_STATUSES,
    async (): Promise<MeetingModelStatusesResult> => {
      try {
        return { success: true, statuses: await meetingNotesModelManager.getStatuses() }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to get model statuses'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.GET_MODEL_STATUS,
    async (_, req: MeetingModelDownloadRequest): Promise<MeetingModelStatusResult> => {
      try {
        return { success: true, status: await meetingNotesModelManager.getStatus(req.model) }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to get model status'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.DOWNLOAD_MODEL,
    async (_, req: MeetingModelDownloadRequest): Promise<MeetingModelStatusResult> => {
      try {
        return { success: true, status: await meetingNotesModelManager.download(req.model) }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to download model'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.CANCEL_MODEL_DOWNLOAD,
    async (_, req: MeetingModelDownloadRequest): Promise<MeetingModelStatusResult> => {
      try {
        return { success: true, status: meetingNotesModelManager.cancelDownload(req.model) }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to cancel model download'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.REMOVE_MODEL,
    async (_, req: MeetingModelRemoveRequest): Promise<MeetingModelStatusResult> => {
      try {
        return { success: true, status: await meetingNotesModelManager.remove(req.model) }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to remove model'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.OPEN_MODEL_DIRECTORY,
    async (): Promise<MeetingNotesResult> => {
      try {
        await meetingNotesModelManager.openModelDirectory()
        return { success: true }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to open model directory'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.START_TRANSCRIPTION,
    async (_, req: MeetingTranscriptionRequest): Promise<TranscriptionStatusResult> => {
      try {
        const recordingStatus = getStatus(req)
        if (hasActiveRecording(recordingStatus)) {
          return { success: false, error: 'Stop the current recording before transcribing' }
        }

        const canTranscribe = await hasUsableRecordingPath(
          recordingStatus.meetingFolderPath,
          recordingStatus.recordingPath
        )
        if (!canTranscribe) {
          return { success: false, error: 'Import or record audio before transcribing' }
        }

        const requestedModel = req.options?.model ?? 'small'
        const modelStatus = await meetingNotesModelManager.getStatus(requestedModel)
        if (modelStatus.state !== 'ready') {
          return {
            success: false,
            error: `${modelStatus.label} is not ready. Download the model before transcribing.`
          }
        }

        const existing = getTranscriptionStatus(req)
        if (hasActiveTranscription(existing)) {
          return { success: true, status: existing }
        }
        if (existing.state === 'completed' && !req.force) {
          return { success: true, status: existing }
        }

        await ensureMeetingOutputFolder(req.meetingFolderPath)
        if (existing.state === 'completed' && req.force && recordingStatus.recordFolderPath) {
          await archiveExistingTranscript(recordingStatus.recordFolderPath)
        }
        const queued = updateTranscriptionStatus({
          ...existing,
          state: 'queued',
          modelName: req.options?.model ?? 'small',
          progress: 8,
          startedAt: Date.now(),
          completedAt: null,
          recordingPath: recordingStatus.recordingPath,
          transcriptPath: null,
          segments: [],
          warnings: [],
          options: req.options,
          error: null
        })
        await writeTranscriptArtifact(recordingStatus, queued)
        scheduleTranscriptionCompletion(queued)
        return { success: true, status: queued }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to start transcription'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.CANCEL_TRANSCRIPTION,
    async (_, req: MeetingTranscriptionControlRequest): Promise<TranscriptionStatusResult> => {
      try {
        const key = getStatusKey(req)
        const current = transcriptionStatuses.get(key)
        if (!current) return { success: false, error: 'Transcription status not found' }
        if (!hasActiveTranscription(current)) return { success: true, status: current }

        clearTranscriptionTimers(key)
        await meetingTranscriptionService.cancel(key)
        const cancelled = updateTranscriptionStatus({
          ...current,
          state: 'cancelled',
          progress: 0,
          completedAt: Date.now(),
          error: null
        })
        const recordingStatus = getStatusForRequest(req)
        if (recordingStatus) {
          await writeTranscriptArtifact(recordingStatus, cancelled)
        }
        return { success: true, status: cancelled }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to cancel transcription'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.GET_RECORDING_STATUS,
    async (_, req: MeetingRecordingRequest): Promise<RecordingStatusResult> => {
      if (req.recordFolderPath) {
        const record = await getRecordSummary(req.recordFolderPath)
        if (record?.audioPath) {
          return {
            success: true,
            status: updateStatus({
              ...getStatus(req),
              recordName: record.name,
              state: 'stopped',
              source: record.source,
              elapsedMs: record.durationMs,
              recordingPath: record.audioPath,
              mimeType: null,
              readyForTranscription: true,
              error: null
            })
          }
        }
      }
      return { success: true, status: getStatus(req) }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.GET_RECORDING_AUDIO_SOURCE,
    async (
      _,
      req: MeetingRecordingAudioSourceRequest
    ): Promise<MeetingRecordingAudioSourceResult> => {
      try {
        return await getRecordingAudioSource(req)
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to load recording audio'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.UPDATE_RECORD_NAME,
    async (_, req: MeetingRecordNameRequest): Promise<MeetingRecordNameResult> => {
      try {
        if (!isPathInsideFolder(getRecordsRoot(req.meetingFolderPath), req.recordFolderPath)) {
          return { success: false, error: 'Record folder is outside this meeting' }
        }

        const name = req.name.trim() || 'Recording'
        let recordFolderPath = req.recordFolderPath
        const status = getStatusForRequest(req)
        await writeRecordMeta(recordFolderPath, { name })

        if (status && hasActiveRecording(status)) {
          updateStatus({ ...status, recordName: name })
        } else {
          const nextRecordFolderPath = await renameRecordFolderForName(
            req.meetingFolderPath,
            recordFolderPath,
            name
          )
          if (status) {
            updateRecordIdentity(
              recordFolderPath,
              remapRecordingStatusFolder({ ...status, recordName: name }, nextRecordFolderPath)
            )
          }
          recordFolderPath = nextRecordFolderPath
        }

        const record = await getRecordSummary(recordFolderPath)
        if (!record) return { success: false, error: 'Record not found' }
        return { success: true, record }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to rename recording'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.DELETE_RECORD,
    async (_, req: MeetingRecordDeleteRequest): Promise<MeetingRecordDeleteResult> => {
      try {
        await deleteRecord(req)
        return { success: true }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to delete recording'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.GET_ARTIFACT_SUMMARY,
    async (_, req: MeetingRecordingRequest): Promise<MeetingArtifactSummaryResult> => {
      try {
        if (!existsSync(req.meetingFolderPath)) {
          return { success: false, error: 'Meeting folder does not exist' }
        }

        return { success: true, summary: await getArtifactSummary(req.meetingFolderPath) }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to inspect meeting artifacts'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.GET_TRANSCRIPT_TEXT,
    async (_, req: MeetingTranscriptTextRequest): Promise<MeetingTranscriptTextResult> => {
      try {
        return { success: true, text: await getTranscriptText(req) }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to load transcript text'
        }
      }
    }
  )

  ipcMain.handle(
    MEETING_NOTES_IPC_CHANNELS.COPY_TRANSCRIPT_TEXT,
    async (_, req: MeetingTranscriptTextRequest): Promise<MeetingTranscriptCopyResult> => {
      try {
        clipboard.writeText(await getTranscriptText(req))
        return { success: true }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to copy transcript text'
        }
      }
    }
  )
}

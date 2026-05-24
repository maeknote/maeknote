import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import {
  AudioLines,
  AlertCircle,
  Captions,
  Check,
  ChevronDown,
  CircleStop,
  Download,
  ExternalLink,
  FileAudio,
  FolderOpen,
  Loader2,
  Maximize2,
  Mic,
  Minimize2,
  MonitorSpeaker,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
  Volume2,
  X
} from 'lucide-react'
import { Button, ToastContainer, ToastProvider, useToast } from '@renderer/shared/components'
import type {
  MeetingModelStatus,
  MeetingRecordingPermissions,
  MeetingRecordingSource,
  MeetingRecordingStatus,
  MeetingTranscriptionModel,
  MeetingTranscriptionOptions,
  MeetingTranscriptionResourceProfile,
  MeetingRecordingWindowContext,
  MeetingTranscriptionStatus
} from '@shared/meeting-notes'

const dragRegionStyle = { WebkitAppRegion: 'drag' } as React.CSSProperties
const noDragStyle = { WebkitAppRegion: 'no-drag' } as React.CSSProperties

const SOURCE_OPTIONS: Array<{
  value: MeetingRecordingSource
  label: string
  icon: typeof Mic
}> = [
  { value: 'microphone', label: 'Microphone', icon: Mic },
  { value: 'system', label: 'System Audio', icon: MonitorSpeaker },
  { value: 'microphone-system', label: 'Microphone + System Audio', icon: Volume2 }
]

const TRANSCRIPTION_MODEL_OPTIONS: Array<{ value: MeetingTranscriptionModel; label: string }> = [
  { value: 'small', label: 'Small' },
  { value: 'large-v3-turbo', label: 'Large v3 Turbo' }
]

const LANGUAGE_OPTIONS = [
  { value: '', label: 'Auto' },
  { value: 'en', label: 'English' },
  { value: 'ko', label: 'Korean' }
]

const RESOURCE_PROFILE_OPTIONS: Array<{
  value: MeetingTranscriptionResourceProfile
  label: string
}> = [
  { value: 'low-memory', label: 'Low memory' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'accuracy', label: 'Accuracy' }
]

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const base = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  return hours > 0 ? `${String(hours).padStart(2, '0')}:${base}` : base
}

function sourceLabel(source: MeetingRecordingStatus['source']): string {
  if (source === 'imported') return 'Imported audio'
  return SOURCE_OPTIONS.find((option) => option.value === source)?.label ?? 'No source'
}

function fileNameFromPath(filePath: string): string {
  return filePath.split(/[\\/]/).filter(Boolean).at(-1) ?? filePath
}

function formatBytes(bytes: number | null): string {
  if (!bytes) return 'Unknown size'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  return `${value >= 10 || unitIndex === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIndex]}`
}

function stateLabel(status: MeetingRecordingStatus | null): string {
  if (!status) return 'Ready'
  if (status.state === 'imported') return 'Audio imported'
  if (status.state === 'stopped') return 'Recording saved'
  if (status.state === 'error') return 'Recording error'
  return status.state.charAt(0).toUpperCase() + status.state.slice(1)
}

function transcriptionStateLabel(status: MeetingTranscriptionStatus | null): string {
  if (!status) return 'Waiting for audio'
  if (status.state === 'idle') return 'Waiting for audio'
  if (status.state === 'ready') return 'Ready to transcribe'
  if (status.state === 'queued') return 'Queued'
  if (status.state === 'transcribing') return 'Transcribing'
  if (status.state === 'completed') return 'Transcript ready'
  if (status.state === 'cancelled') return 'Transcription cancelled'
  return 'Transcription error'
}

function isActiveTranscription(status: MeetingTranscriptionStatus | null): boolean {
  return status?.state === 'queued' || status?.state === 'transcribing'
}

function modelStateLabel(status: MeetingModelStatus | null): string {
  if (!status) return 'Checking model'
  if (status.state === 'missing') return 'Missing'
  if (status.state === 'downloading') return 'Downloading'
  if (status.state === 'verifying') return 'Verifying'
  if (status.state === 'ready') {
    if (status.source === 'env') return 'Ready from environment override'
    if (status.source === 'resource') return 'Ready from local resources'
    return 'Ready'
  }
  if (status.state === 'failed') return 'Failed'
  if (status.state === 'cancelled') return 'Cancelled'
  return 'Removing'
}

function isModelReady(status: MeetingModelStatus | null): boolean {
  return status?.state === 'ready'
}

function LevelMeter({ label, value }: { label: string; value: number }): ReactElement {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] text-muted-text">
        <span>{label}</span>
        <span>{Math.round(Math.max(0, Math.min(1, value)) * 100)}%</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-neutral-ink/10">
        <div
          className="h-full rounded-full bg-maek-red transition-[width]"
          style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }}
        />
      </div>
    </div>
  )
}

function permissionStatusLabel(status: MeetingRecordingPermissions['microphone']): string {
  if (status === 'not-determined') return 'Not requested'
  return status.charAt(0).toUpperCase() + status.slice(1)
}

function sourceNeedsMicrophone(source: MeetingRecordingSource): boolean {
  return source === 'microphone' || source === 'microphone-system'
}

function sourceNeedsScreen(): boolean {
  return false
}

function requiresSettings(status: MeetingRecordingPermissions['microphone']): boolean {
  return status === 'denied' || status === 'restricted' || status === 'unknown'
}

function RecordingAppContent(): ReactElement {
  const { showToast } = useToast()
  const [context, setContext] = useState<MeetingRecordingWindowContext | null>(null)
  const [status, setStatus] = useState<MeetingRecordingStatus | null>(null)
  const [transcriptionStatus, setTranscriptionStatus] = useState<MeetingTranscriptionStatus | null>(
    null
  )
  const [modelStatuses, setModelStatuses] = useState<MeetingModelStatus[]>([])
  const [source, setSource] = useState<MeetingRecordingSource>('microphone-system')
  const [permissions, setPermissions] = useState<MeetingRecordingPermissions | null>(null)
  const [showSourceMenu, setShowSourceMenu] = useState(false)
  const [mode, setMode] = useState<'expanded' | 'compact'>('expanded')
  const [recordNameDraft, setRecordNameDraft] = useState('Recording')
  const [transcriptionOptions, setTranscriptionOptions] = useState<
    Required<Pick<MeetingTranscriptionOptions, 'model' | 'resourceProfile'>> &
      Pick<MeetingTranscriptionOptions, 'language' | 'wordTimestamps' | 'speakerDiarization'>
  >({
    model: 'small',
    language: null,
    resourceProfile: 'low-memory',
    wordTimestamps: false,
    speakerDiarization: false
  })
  const [audioSrc, setAudioSrc] = useState<string | null>(null)
  const [audioLoadError, setAudioLoadError] = useState<string | null>(null)
  const [now, setNow] = useState(0)
  const meetingFolderPathRef = useRef<string | null>(null)
  const recordFolderPathRef = useRef<string | null>(null)

  const applyModelStatus = useCallback((nextStatus: MeetingModelStatus): void => {
    setModelStatuses((current) => {
      const exists = current.some((status) => status.id === nextStatus.id)
      if (!exists) return [...current, nextStatus]
      return current.map((status) => (status.id === nextStatus.id ? nextStatus : status))
    })
  }, [])

  const applyRecordingStatus = useCallback((nextStatus: MeetingRecordingStatus): void => {
    if (nextStatus.recordFolderPath) {
      recordFolderPathRef.current = nextStatus.recordFolderPath
      setContext((current) =>
        current ? { ...current, recordFolderPath: nextStatus.recordFolderPath } : current
      )
    }
    setStatus(nextStatus)
    setRecordNameDraft(nextStatus.recordName)
  }, [])

  useEffect(() => {
    const root = document.getElementById('root')
    const previousHtmlBackground = document.documentElement.style.background
    const previousBodyBackground = document.body.style.background
    const previousRootBackground = root?.style.background ?? ''

    document.documentElement.style.background = 'transparent'
    document.body.style.background = 'transparent'
    if (root) root.style.background = 'transparent'

    return () => {
      document.documentElement.style.background = previousHtmlBackground
      document.body.style.background = previousBodyBackground
      if (root) root.style.background = previousRootBackground
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void window.api.meetingNotes.getRecordingWindowContext().then((result) => {
      if (cancelled) return
      if (result.success && result.context) {
        meetingFolderPathRef.current = result.context.meetingFolderPath
        recordFolderPathRef.current = result.context.recordFolderPath
        setContext(result.context)
        void window.api.meetingNotes.getRecordingStatus(result.context).then((statusResult) => {
          if (!cancelled && statusResult.success) {
            applyRecordingStatus(statusResult.status)
          }
        })
        void window.api.meetingNotes
          .getTranscriptionStatus(result.context)
          .then((transcriptionResult) => {
            if (!cancelled && transcriptionResult.success) {
              setTranscriptionStatus(transcriptionResult.status)
            }
          })
        void window.api.meetingNotes.getModelStatuses().then((modelResult) => {
          if (!cancelled && modelResult.success) {
            setModelStatuses(modelResult.statuses)
          }
        })
      }
    })

    const unsubscribe = window.api.meetingNotes.onRecordingStatusChanged((nextStatus) => {
      if (meetingFolderPathRef.current !== nextStatus.meetingFolderPath) return
      if (
        recordFolderPathRef.current &&
        recordFolderPathRef.current !== nextStatus.recordFolderPath
      ) {
        return
      }
      if (!recordFolderPathRef.current && nextStatus.recordFolderPath) {
        recordFolderPathRef.current = nextStatus.recordFolderPath
        setContext((current) =>
          current ? { ...current, recordFolderPath: nextStatus.recordFolderPath } : current
        )
      }
      applyRecordingStatus(nextStatus)
      void window.api.meetingNotes
        .getTranscriptionStatus({
          meetingFolderPath: nextStatus.meetingFolderPath,
          meetingTitle: nextStatus.meetingTitle,
          recordFolderPath: nextStatus.recordFolderPath ?? undefined
        })
        .then((transcriptionResult) => {
          if (transcriptionResult.success) setTranscriptionStatus(transcriptionResult.status)
        })
    })
    const unsubscribeTranscription = window.api.meetingNotes.onTranscriptionStatusChanged(
      (nextStatus) => {
        if (meetingFolderPathRef.current !== nextStatus.meetingFolderPath) return
        if (
          recordFolderPathRef.current &&
          recordFolderPathRef.current !== nextStatus.recordFolderPath
        ) {
          return
        }
        setTranscriptionStatus(nextStatus)
      }
    )
    const unsubscribeModelStatus = window.api.meetingNotes.onModelStatusChanged(applyModelStatus)

    return () => {
      cancelled = true
      unsubscribe()
      unsubscribeTranscription()
      unsubscribeModelStatus()
    }
  }, [applyModelStatus, applyRecordingStatus])

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    let cancelled = false
    let objectUrl: string | null = null
    void Promise.resolve().then(() => {
      if (cancelled) return
      setAudioSrc(null)
      setAudioLoadError(null)
    })

    if (!context || !status?.recordingPath) {
      return () => undefined
    }

    void window.api.meetingNotes
      .getRecordingAudioSource({
        meetingFolderPath: context.meetingFolderPath,
        recordingPath: status.recordingPath
      })
      .then((result) => {
        if (cancelled) return
        if (!result.success) {
          setAudioLoadError(result.error)
          return
        }

        objectUrl = URL.createObjectURL(
          new Blob([result.audio.bytes], {
            type: result.audio.mime ?? 'audio/webm'
          })
        )
        setAudioSrc(objectUrl)
      })
      .catch((error) => {
        if (!cancelled) {
          setAudioLoadError(error instanceof Error ? error.message : 'Failed to load audio')
        }
      })

    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [context, status?.recordingPath])

  const elapsedMs = useMemo(() => {
    if (!status) return 0
    if (status.state === 'recording' && status.startedAt) return now - status.startedAt
    return status.elapsedMs
  }, [now, status])

  async function runAction(
    action: () => Promise<{ success: boolean; error?: string }>
  ): Promise<void> {
    try {
      const result = await action()
      if (!result.success && result.error !== 'cancelled') {
        showToast(result.error ?? 'Recording action failed', 'error')
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Recording action failed', 'error')
    }
  }

  async function setWindowMode(nextMode: 'expanded' | 'compact'): Promise<void> {
    setMode(nextMode)
    const result = await window.api.meetingNotes.setRecordingWindowMode({ mode: nextMode })
    if (!result.success) showToast(result.error, 'error')
  }

  async function refreshRecordingPermissions(): Promise<MeetingRecordingPermissions | null> {
    const result = await window.api.meetingNotes.getRecordingPermissions({
      includeScreen: sourceNeedsScreen()
    })
    if (!result.success) {
      showToast(result.error, 'error')
      return null
    }

    setPermissions(result.permissions)
    return result.permissions
  }

  async function requestRecordingPermissions(): Promise<void> {
    const result = await window.api.meetingNotes.requestRecordingPermissions({
      includeScreen: sourceNeedsScreen()
    })
    if (!result.success) {
      showToast(result.error, 'error')
      return
    }

    setPermissions(result.permissions)
    if (result.permissions.microphone !== 'granted') {
      showToast('Microphone permission is required for microphone recording', 'error')
    }
  }

  async function openPermissionSettings(kind: 'microphone' | 'screen'): Promise<void> {
    const result = await window.api.meetingNotes.openRecordingPermissionSettings({ kind })
    if (!result.success) {
      showToast(result.error, 'error')
      return
    }

    await refreshRecordingPermissions()
  }

  async function ensurePermissionsForSource(): Promise<boolean> {
    const nextPermissions = await refreshRecordingPermissions()
    if (!nextPermissions) return true

    // Native recording permission is owned by the helper process. The Electron
    // permission status can differ in dev mode, so do not block startup here.
    return true
  }

  async function startRecording(): Promise<void> {
    if (!context) return
    setShowSourceMenu(false)
    try {
      const permissionsReady = await ensurePermissionsForSource()
      if (!permissionsReady) return

      const result = await window.api.meetingNotes.startRecording({ ...context, source })
      if (!result.success) {
        showToast(result.error, 'error')
        return
      }
      applyRecordingStatus(result.status)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to start recording'
      showToast(message, 'error')
    }
  }

  async function pauseRecording(): Promise<void> {
    if (!context) return
    await runAction(() => window.api.meetingNotes.pauseRecording(context))
  }

  async function resumeRecording(): Promise<void> {
    if (!context) return
    await runAction(() => window.api.meetingNotes.resumeRecording(context))
  }

  async function stopRecording(): Promise<void> {
    if (!context) return
    const result = await window.api.meetingNotes.stopRecording(context)
    if (!result.success) {
      showToast(result.error, 'error')
      return
    }
    applyRecordingStatus(result.status)
  }

  async function importAudio(): Promise<void> {
    if (!context) return
    const result = await window.api.meetingNotes.importAudio(context)
    if (!result.success) {
      if (result.error !== 'cancelled') showToast(result.error, 'error')
      return
    }
    applyRecordingStatus(result.status)
  }

  async function startTranscription(): Promise<void> {
    if (!context) return
    const options: MeetingTranscriptionOptions = {
      ...transcriptionOptions,
      language: transcriptionOptions.language || null
    }
    const force =
      transcriptionStatus?.state === 'completed'
        ? window.confirm(
            'A transcript already exists for this recording. Regenerate it and replace the current transcript?'
          )
        : false
    if (transcriptionStatus?.state === 'completed' && !force) return

    const result = await window.api.meetingNotes.startTranscription({ ...context, force, options })
    if (!result.success) {
      showToast(result.error, 'error')
      return
    }
    setTranscriptionStatus(result.status)
  }

  async function saveRecordName(): Promise<void> {
    if (!context?.recordFolderPath) return
    const result = await window.api.meetingNotes.updateRecordName({
      meetingFolderPath: context.meetingFolderPath,
      recordFolderPath: context.recordFolderPath,
      name: recordNameDraft
    })
    if (!result.success) {
      showToast(result.error, 'error')
      return
    }
    setRecordNameDraft(result.record.name)
    recordFolderPathRef.current = result.record.folderPath
    setContext((current) =>
      current ? { ...current, recordFolderPath: result.record.folderPath } : current
    )
    setStatus((current) =>
      current
        ? {
            ...current,
            recordFolderPath: result.record.folderPath,
            recordName: result.record.name,
            recordingPath: result.record.audioPath ?? current.recordingPath
          }
        : current
    )
  }

  async function cancelTranscription(): Promise<void> {
    if (!context) return
    const result = await window.api.meetingNotes.cancelTranscription({
      meetingFolderPath: context.meetingFolderPath,
      recordFolderPath: context.recordFolderPath ?? undefined
    })
    if (!result.success) {
      showToast(result.error, 'error')
      return
    }
    setTranscriptionStatus(result.status)
  }

  async function downloadSelectedModel(model: MeetingTranscriptionModel): Promise<void> {
    const result = await window.api.meetingNotes.downloadModel({ model })
    if (!result.success) {
      showToast(result.error, 'error')
      return
    }
    applyModelStatus(result.status)
  }

  async function cancelModelDownload(model: MeetingTranscriptionModel): Promise<void> {
    const result = await window.api.meetingNotes.cancelModelDownload({ model })
    if (!result.success) {
      showToast(result.error, 'error')
      return
    }
    applyModelStatus(result.status)
  }

  async function removeModel(model: MeetingTranscriptionModel): Promise<void> {
    const status = modelStatuses.find((item) => item.id === model)
    if (!status) return
    const confirmed = window.confirm(`Remove the downloaded ${status.label} model from this app?`)
    if (!confirmed) return

    const result = await window.api.meetingNotes.removeModel({ model })
    if (!result.success) {
      showToast(result.error, 'error')
      return
    }
    applyModelStatus(result.status)
  }

  async function openModelDirectory(): Promise<void> {
    const result = await window.api.meetingNotes.openModelDirectory()
    if (!result.success) showToast(result.error, 'error')
  }

  if (!context) {
    return (
      <div
        className="flex h-screen items-center justify-center bg-transparent text-sm text-muted-text"
        style={dragRegionStyle}
      >
        Loading recording controls
      </div>
    )
  }

  const isRecording = status?.state === 'recording'
  const isPaused = status?.state === 'paused'
  const hasLiveRecording = isRecording || isPaused
  const microphoneNeedsAttention =
    sourceNeedsMicrophone(source) && Boolean(permissions) && permissions?.microphone !== 'granted'
  const screenNeedsAttention =
    sourceNeedsScreen() &&
    Boolean(permissions) &&
    requiresSettings(permissions?.screen ?? 'unknown')
  const showPermissionPanel =
    !hasLiveRecording && (microphoneNeedsAttention || screenNeedsAttention)
  const savedFileName = status?.recordingPath ? fileNameFromPath(status.recordingPath) : null
  const activeTranscription = isActiveTranscription(transcriptionStatus)
  const selectedModelStatus =
    modelStatuses.find((modelStatus) => modelStatus.id === transcriptionOptions.model) ?? null
  const selectedModelReady = isModelReady(selectedModelStatus)
  const hasTranscribableAudio = Boolean(status?.readyForTranscription && status.recordingPath)
  const hasRecord = Boolean(status?.recordingPath || context.recordFolderPath || hasLiveRecording)
  const canStartTranscription =
    hasTranscribableAudio && !hasLiveRecording && !activeTranscription && selectedModelReady
  const transcriptionDisabledReason = hasLiveRecording
    ? 'Stop the current recording before generating a transcript'
    : activeTranscription
      ? 'Transcription is already running'
      : !hasTranscribableAudio
        ? 'Import or record audio before generating a transcript'
        : !selectedModelReady
          ? `${selectedModelStatus?.label ?? 'Selected model'} is not ready`
          : 'Import or record audio before generating a transcript'
  if (mode === 'compact') {
    return (
      <div
        className="glass-modal relative h-screen overflow-hidden rounded-xl text-neutral-ink"
        style={dragRegionStyle}
      >
        <div className="absolute left-1/2 top-1/2 flex max-w-[280px] -translate-x-1/2 -translate-y-1/2 items-center justify-center gap-2">
          {hasLiveRecording ? (
            <>
              <div className="min-w-[72px] text-center font-mono text-lg font-semibold">
                {formatDuration(elapsedMs)}
              </div>
              <AudioLines className="h-4 w-4 shrink-0 text-maek-red" />
              <button
                type="button"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-transparent text-muted-text transition-colors hover:bg-neutral-ink/10 hover:text-neutral-ink"
                style={noDragStyle}
                title={isPaused ? 'Resume' : 'Pause'}
                aria-label={isPaused ? 'Resume recording' : 'Pause recording'}
                onClick={() => void (isPaused ? resumeRecording() : pauseRecording())}
              >
                {isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-transparent text-muted-text transition-colors hover:bg-neutral-ink/10 hover:text-neutral-ink"
                style={noDragStyle}
                title="Stop"
                aria-label="Stop recording"
                onClick={() => void stopRecording()}
              >
                <CircleStop className="h-3.5 w-3.5" />
              </button>
            </>
          ) : hasRecord ? (
            <>
              <FileAudio
                className={`h-4 w-4 shrink-0 ${status?.state === 'error' ? 'text-maek-red' : 'text-muted-text'}`}
              />
              <div className="min-w-0 text-center">
                <div className="truncate text-sm font-semibold">{stateLabel(status)}</div>
                <div className="truncate text-[11px] text-muted-text">
                  {savedFileName ?? sourceLabel(status?.source ?? null)}
                </div>
              </div>
            </>
          ) : (
            <>
              <Mic className="h-4 w-4 shrink-0 text-maek-red" />
              <div className="min-w-0 text-center">
                <div className="truncate text-sm font-semibold">Ready to record</div>
                <div className="truncate text-[11px] text-muted-text">{sourceLabel(source)}</div>
              </div>
            </>
          )}
        </div>
        <button
          type="button"
          className="absolute right-3 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md bg-transparent text-muted-text transition-colors hover:bg-neutral-ink/10 hover:text-neutral-ink"
          style={noDragStyle}
          title="Expand"
          aria-label="Expand recording window"
          onClick={() => void setWindowMode('expanded')}
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>
    )
  }

  return (
    <div
      className="glass-modal h-screen overflow-hidden rounded-xl text-neutral-ink"
      style={dragRegionStyle}
    >
      <div className="flex h-full flex-col bg-surface/55">
        <header className="flex h-11 shrink-0 items-center gap-2.5 border-b border-border-subtle/70 px-3 pl-20">
          <AudioLines className="h-4 w-4 text-maek-red" />
          {hasRecord ? (
            <input
              value={recordNameDraft}
              onChange={(event) => setRecordNameDraft(event.target.value)}
              onBlur={() => void saveRecordName()}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.currentTarget.blur()
                }
              }}
              className="min-w-0 flex-1 rounded-md bg-transparent px-1 py-0.5 text-sm font-semibold text-neutral-ink outline-none focus:bg-surface-overlay"
              style={noDragStyle}
              aria-label="Recording name"
            />
          ) : (
            <div className="min-w-0 flex-1 truncate text-sm font-semibold">
              {context.meetingTitle}
            </div>
          )}
          <button
            type="button"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-transparent text-muted-text transition-colors hover:bg-neutral-ink/10 hover:text-neutral-ink"
            style={noDragStyle}
            title="Compact"
            aria-label="Compact recording window"
            onClick={() => void setWindowMode('compact')}
          >
            <Minimize2 className="h-3.5 w-3.5" />
          </button>
        </header>

        <main className="flex-1 overflow-auto p-4" style={noDragStyle}>
          <section className="space-y-3">
            {hasLiveRecording && (
              <div className="space-y-3">
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <div className="font-mono text-4xl font-semibold leading-none">
                      {formatDuration(elapsedMs)}
                    </div>
                    <div className="mt-2 flex items-center gap-2 text-xs text-muted-text">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          isRecording ? 'bg-maek-red' : 'bg-amber-500'
                        }`}
                      />
                      <span>{stateLabel(status)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border-subtle/80 bg-surface-overlay/70 text-muted-text transition-colors hover:bg-neutral-ink/10 hover:text-neutral-ink disabled:opacity-50"
                      title={isPaused ? 'Resume' : 'Pause'}
                      aria-label={isPaused ? 'Resume recording' : 'Pause recording'}
                      onClick={() => void (isPaused ? resumeRecording() : pauseRecording())}
                    >
                      {isPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-maek-red text-white transition-colors hover:bg-maek-red/90 disabled:opacity-50"
                      title="Stop"
                      aria-label="Stop recording"
                      onClick={() => void stopRecording()}
                    >
                      <CircleStop className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="glass-surface grid gap-2 rounded-lg p-3">
                  {sourceNeedsMicrophone(status?.source as MeetingRecordingSource) && (
                    <LevelMeter label="Microphone" value={status?.micLevel ?? 0} />
                  )}
                  {(status?.source === 'system' || status?.source === 'microphone-system') && (
                    <LevelMeter label="System audio" value={status?.systemLevel ?? 0} />
                  )}
                </div>
              </div>
            )}

            {showPermissionPanel && permissions && (
              <div className="glass-surface space-y-2 rounded-lg p-3">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase text-muted-text">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Recording Permissions
                </div>
                <div className="grid gap-2 text-xs text-muted-text">
                  {microphoneNeedsAttention && (
                    <div className="flex items-center justify-between gap-2">
                      <span>Microphone: {permissionStatusLabel(permissions.microphone)}</span>
                      <button
                        type="button"
                        className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-border-subtle/80 bg-surface-overlay/70 px-2 text-neutral-ink transition-colors hover:bg-neutral-ink/10"
                        onClick={() =>
                          void (permissions.canRequestMicrophone &&
                          permissions.microphone === 'not-determined'
                            ? requestRecordingPermissions()
                            : openPermissionSettings('microphone'))
                        }
                      >
                        <Mic className="h-3.5 w-3.5" />
                        {permissions.microphone === 'not-determined' ? 'Request' : 'Settings'}
                      </button>
                    </div>
                  )}
                  {screenNeedsAttention && (
                    <div className="flex items-center justify-between gap-2">
                      <span>Screen Recording: {permissionStatusLabel(permissions.screen)}</span>
                      <button
                        type="button"
                        className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-border-subtle/80 bg-surface-overlay/70 px-2 text-neutral-ink transition-colors hover:bg-neutral-ink/10"
                        onClick={() => void openPermissionSettings('screen')}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Settings
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {!hasRecord && (
              <div className="grid min-h-[170px] place-items-center">
                <div className="grid w-full max-w-[280px] gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-12 w-full justify-center border-border-subtle/80 bg-surface-overlay/70"
                    disabled={hasLiveRecording}
                    onClick={() => void importAudio()}
                  >
                    <Upload className="h-4 w-4" />
                    Import Audio
                  </Button>
                  <div className="flex h-12 w-full overflow-hidden rounded-md bg-maek-red text-white shadow-sm">
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center justify-center gap-2 px-4 text-left transition-colors hover:bg-white/10"
                      disabled={hasLiveRecording}
                      onClick={() => void startRecording()}
                    >
                      <Mic className="h-4 w-4 shrink-0" />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium leading-4">Record New</span>
                        <span className="block truncate text-[11px] font-normal leading-4 text-white/70">
                          {sourceLabel(source)}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="flex w-10 shrink-0 items-center justify-center border-l border-white/20 transition-colors hover:bg-white/12"
                      title="Change audio source"
                      aria-label="Change audio source"
                      aria-haspopup="menu"
                      aria-expanded={showSourceMenu}
                      disabled={hasLiveRecording}
                      onClick={() => setShowSourceMenu((open) => !open)}
                    >
                      <ChevronDown
                        className={`h-4 w-4 transition-transform ${showSourceMenu ? 'rotate-180' : ''}`}
                      />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {showSourceMenu && (
              <div className="glass-surface rounded-lg p-2" role="menu">
                <div className="px-2 pb-2 text-xs font-semibold uppercase text-muted-text">
                  Audio Source
                </div>
                <div className="grid gap-1">
                  {SOURCE_OPTIONS.map((option) => {
                    const Icon = option.icon
                    const active = source === option.value
                    return (
                      <button
                        key={option.value}
                        type="button"
                        className={`flex h-9 items-center gap-2 rounded-md px-3 text-left text-sm transition-colors ${
                          active
                            ? 'bg-maek-red/10 text-neutral-ink'
                            : 'bg-transparent text-muted-text hover:bg-neutral-ink/10 hover:text-neutral-ink'
                        }`}
                        onClick={() => {
                          setSource(option.value)
                          setShowSourceMenu(false)
                          void refreshRecordingPermissions()
                        }}
                        role="menuitemradio"
                        aria-checked={active}
                      >
                        <Icon className="h-4 w-4" />
                        <span className="flex-1">{option.label}</span>
                        {active && <Check className="h-4 w-4 text-maek-red" />}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {hasRecord && !showSourceMenu && (
              <div className="space-y-3">
                <div className="glass-surface space-y-2 rounded-lg p-3 text-xs">
                  {status?.error && (
                    <div className="flex items-start gap-2 text-maek-red">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0 break-words">{status.error}</span>
                    </div>
                  )}
                  {(status?.warnings ?? []).map((warning) => (
                    <div key={warning.code} className="flex items-start gap-2 text-amber-700">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0 break-words">{warning.message}</span>
                    </div>
                  ))}
                  <div className="flex items-center gap-2 text-muted-text">
                    <FileAudio className="h-3.5 w-3.5 shrink-0" />
                    <span className="shrink-0 text-neutral-ink">{stateLabel(status)}</span>
                    <span className="min-w-0 truncate" title={status?.recordingPath ?? undefined}>
                      {savedFileName ?? sourceLabel(status?.source ?? null)}
                    </span>
                  </div>
                  {audioSrc && (
                    <audio className="mt-2 w-full" controls src={audioSrc}>
                      Audio preview is not available.
                    </audio>
                  )}
                  {audioLoadError && (
                    <div className="flex items-start gap-2 text-maek-red">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0 break-words">{audioLoadError}</span>
                    </div>
                  )}
                </div>

                <div className="glass-surface space-y-3 rounded-lg p-3 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-semibold uppercase text-muted-text">
                        <Captions className="h-3.5 w-3.5" />
                        Transcription
                      </div>
                      <div className="mt-1 truncate text-[11px] text-muted-text">
                        {transcriptionStateLabel(transcriptionStatus)}
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="focus-ring-red h-8 shrink-0 border-border-subtle/80 bg-surface-overlay/70 px-2 text-xs"
                      disabled={!canStartTranscription}
                      title={
                        canStartTranscription
                          ? transcriptionStatus?.state === 'completed'
                            ? 'Regenerate transcript'
                            : 'Generate transcript'
                          : transcriptionDisabledReason
                      }
                      onClick={() => void startTranscription()}
                    >
                      <Captions className="h-3.5 w-3.5" />
                      {transcriptionStatus?.state === 'completed' ? 'Regenerate' : 'Transcript'}
                    </Button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="grid gap-1 text-muted-text">
                      <span>Model</span>
                      <select
                        className="focus-ring-red h-8 rounded-md border border-border-subtle/80 bg-surface-overlay/70 px-2 text-neutral-ink outline-none"
                        value={transcriptionOptions.model}
                        disabled={activeTranscription}
                        onChange={(event) => {
                          const model = event.target.value as MeetingTranscriptionModel
                          setTranscriptionOptions((current) => ({
                            ...current,
                            model
                          }))
                        }}
                      >
                        {TRANSCRIPTION_MODEL_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="grid gap-1 text-muted-text">
                      <span>Language</span>
                      <select
                        className="focus-ring-red h-8 rounded-md border border-border-subtle/80 bg-surface-overlay/70 px-2 text-neutral-ink outline-none"
                        value={transcriptionOptions.language ?? ''}
                        disabled={activeTranscription}
                        onChange={(event) =>
                          setTranscriptionOptions((current) => ({
                            ...current,
                            language: event.target.value || null
                          }))
                        }
                      >
                        {LANGUAGE_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="grid gap-1 text-muted-text">
                      <span>Profile</span>
                      <select
                        className="focus-ring-red h-8 rounded-md border border-border-subtle/80 bg-surface-overlay/70 px-2 text-neutral-ink outline-none"
                        value={transcriptionOptions.resourceProfile}
                        disabled={activeTranscription}
                        onChange={(event) =>
                          setTranscriptionOptions((current) => ({
                            ...current,
                            resourceProfile: event.target
                              .value as MeetingTranscriptionResourceProfile
                          }))
                        }
                      >
                        {RESOURCE_PROFILE_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="grid gap-2 rounded-md border border-border-subtle/70 bg-surface-overlay/45 p-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-neutral-ink">
                          {selectedModelStatus?.state === 'downloading' ||
                          selectedModelStatus?.state === 'verifying' ||
                          selectedModelStatus?.state === 'removing' ? (
                            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-maek-red" />
                          ) : selectedModelReady ? (
                            <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          ) : selectedModelStatus?.state === 'failed' ? (
                            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-maek-red" />
                          ) : (
                            <Download className="h-3.5 w-3.5 shrink-0 text-muted-text" />
                          )}
                          <span className="font-medium">
                            {modelStateLabel(selectedModelStatus)}
                          </span>
                        </div>
                        <div className="mt-1 min-w-0 break-words text-[11px] text-muted-text">
                          {selectedModelStatus?.state === 'ready'
                            ? `${selectedModelStatus.label} is available. ${formatBytes(selectedModelStatus.sizeBytes)}`
                            : `${selectedModelStatus?.label ?? 'Selected model'} is required before transcription. ${formatBytes(
                                selectedModelStatus?.approximateSizeBytes ?? null
                              )}`}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="focus-ring-red inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border-subtle/80 bg-surface-overlay/70 text-muted-text transition-colors hover:bg-neutral-ink/10 hover:text-neutral-ink"
                        title="Open model folder"
                        aria-label="Open model folder"
                        disabled={activeTranscription}
                        onClick={() => void openModelDirectory()}
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {selectedModelStatus?.progress && (
                      <div className="grid gap-1" aria-live="polite">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-text">
                          <span>
                            {formatBytes(selectedModelStatus.progress.receivedBytes)} downloaded
                          </span>
                          <span>
                            {selectedModelStatus.progress.percent === null
                              ? 'In progress'
                              : `${Math.round(selectedModelStatus.progress.percent)}%`}
                          </span>
                        </div>
                        <div
                          className="h-1.5 overflow-hidden rounded-full bg-neutral-ink/10"
                          aria-label={
                            selectedModelStatus.progress.percent === null
                              ? 'Model download in progress'
                              : `Model download ${Math.round(selectedModelStatus.progress.percent)} percent complete`
                          }
                        >
                          <div
                            className="h-full rounded-full bg-maek-red transition-all"
                            style={{ width: `${selectedModelStatus.progress.percent ?? 15}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {selectedModelStatus?.error && (
                      <div className="flex items-start gap-2 text-maek-red" role="status">
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span className="min-w-0 break-words">{selectedModelStatus.error}</span>
                      </div>
                    )}

                    {!selectedModelReady && (
                      <div className="text-[11px] text-muted-text" role="status">
                        Transcription stays disabled until this model is ready.
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      {selectedModelStatus?.state === 'downloading' ? (
                        <button
                          type="button"
                          className="focus-ring-red inline-flex h-7 items-center gap-1.5 rounded-md border border-border-subtle/80 bg-surface-overlay/70 px-2 text-muted-text transition-colors hover:bg-neutral-ink/10 hover:text-neutral-ink"
                          disabled={activeTranscription}
                          onClick={() => void cancelModelDownload(transcriptionOptions.model)}
                        >
                          <X className="h-3.5 w-3.5" />
                          Cancel
                        </button>
                      ) : selectedModelReady ? (
                        <button
                          type="button"
                          className="focus-ring-red inline-flex h-7 items-center gap-1.5 rounded-md border border-border-subtle/80 bg-surface-overlay/70 px-2 text-muted-text transition-colors hover:bg-neutral-ink/10 hover:text-neutral-ink disabled:opacity-50"
                          disabled={activeTranscription || !selectedModelStatus?.removable}
                          title={
                            selectedModelStatus?.removable
                              ? 'Remove downloaded model'
                              : 'Local development and resource models are not managed by the app'
                          }
                          onClick={() => void removeModel(transcriptionOptions.model)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="focus-ring-red inline-flex h-7 items-center gap-1.5 rounded-md border border-border-subtle/80 bg-surface-overlay/70 px-2 text-neutral-ink transition-colors hover:bg-neutral-ink/10 disabled:opacity-50"
                          disabled={
                            activeTranscription ||
                            selectedModelStatus?.state === 'verifying' ||
                            selectedModelStatus?.state === 'removing'
                          }
                          onClick={() => void downloadSelectedModel(transcriptionOptions.model)}
                        >
                          {selectedModelStatus?.state === 'failed' ||
                          selectedModelStatus?.state === 'cancelled' ? (
                            <RefreshCw className="h-3.5 w-3.5" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                          {selectedModelStatus?.state === 'failed' ||
                          selectedModelStatus?.state === 'cancelled'
                            ? 'Retry'
                            : 'Download'}
                        </button>
                      )}
                      {activeTranscription && (
                        <span className="text-[11px] text-muted-text">
                          Model controls are disabled during transcription.
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-3 text-muted-text">
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="focus-ring-red"
                        checked={transcriptionOptions.wordTimestamps ?? false}
                        disabled={activeTranscription}
                        onChange={(event) =>
                          setTranscriptionOptions((current) => ({
                            ...current,
                            wordTimestamps: event.target.checked
                          }))
                        }
                      />
                      <span>Word timestamps</span>
                    </label>
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="focus-ring-red"
                        checked={transcriptionOptions.speakerDiarization ?? false}
                        disabled={activeTranscription}
                        onChange={(event) =>
                          setTranscriptionOptions((current) => ({
                            ...current,
                            speakerDiarization: event.target.checked
                          }))
                        }
                      />
                      <span>Speaker diarization</span>
                    </label>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {activeTranscription ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-maek-red" />
                      ) : (
                        <Captions className="h-3.5 w-3.5 shrink-0 text-maek-red" />
                      )}
                      <span className="min-w-0 truncate text-neutral-ink">
                        {transcriptionStateLabel(transcriptionStatus)}
                      </span>
                    </div>
                    {activeTranscription && (
                      <button
                        type="button"
                        className="focus-ring-red inline-flex h-7 shrink-0 items-center rounded-md border border-border-subtle/80 bg-surface-overlay/70 px-2 text-muted-text transition-colors hover:bg-neutral-ink/10 hover:text-neutral-ink"
                        onClick={() => void cancelTranscription()}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                  {transcriptionStatus &&
                    (activeTranscription || transcriptionStatus.state === 'completed') && (
                      <div className="h-1.5 overflow-hidden rounded-full bg-neutral-ink/10">
                        <div
                          className="h-full rounded-full bg-maek-red transition-all"
                          style={{ width: `${Math.max(0, transcriptionStatus.progress)}%` }}
                        />
                      </div>
                    )}
                  {transcriptionStatus?.modelName && (
                    <div className="truncate text-muted-text">
                      Model: {transcriptionStatus.modelName}
                    </div>
                  )}
                  {transcriptionStatus?.error && (
                    <div className="flex items-start gap-2 text-maek-red">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0 break-words">{transcriptionStatus.error}</span>
                    </div>
                  )}
                  {(transcriptionStatus?.warnings ?? []).map((warning) => (
                    <div key={warning} className="flex items-start gap-2 text-amber-700">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0 break-words">{warning}</span>
                    </div>
                  ))}
                  {transcriptionStatus?.state === 'completed' &&
                    transcriptionStatus.segments.length === 0 && (
                      <div className="text-muted-text">No transcript segments returned</div>
                    )}
                  {(transcriptionStatus?.segments.length ?? 0) > 0 ? (
                    <div className="max-h-32 space-y-2 overflow-auto">
                      {transcriptionStatus?.segments.map((segment) => (
                        <div key={segment.id} className="rounded-md bg-surface-overlay/70 p-2">
                          <div className="text-[11px] uppercase text-muted-text">
                            {formatDuration(segment.startMs)} - {formatDuration(segment.endMs)}
                          </div>
                          <div className="mt-1 text-neutral-ink">{segment.text}</div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-md bg-surface-overlay/70 p-3 text-muted-text">
                      No transcript yet.
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>
        </main>
      </div>
    </div>
  )
}

export function MeetingRecordingApp(): ReactElement {
  return (
    <ToastProvider>
      <RecordingAppContent />
      <ToastContainer />
    </ToastProvider>
  )
}

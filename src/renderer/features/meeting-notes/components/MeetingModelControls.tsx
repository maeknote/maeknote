import { useMemo, useRef, useState, type ReactElement } from 'react'
import {
  Check,
  ChevronDown,
  Download,
  FolderOpen,
  Loader2,
  RefreshCw,
  Trash2,
  X
} from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { FloatingMenu } from '@renderer/shared/components'
import { useMeetingModelStatuses } from '../hooks/useMeetingModelStatuses'
import type { MeetingModelStatus, MeetingTranscriptionModel } from '@shared/meeting-notes'

const MODEL_DETAILS: Record<
  MeetingTranscriptionModel,
  {
    label: string
    description: string
    downloadHint: string
  }
> = {
  small: {
    label: 'Small',
    description: 'Lightweight and efficient for quick meeting notes.',
    downloadHint: 'Lightweight and efficient.'
  },
  'large-v3-turbo': {
    label: 'Large v3 Turbo',
    description: 'Higher quality for noisy calls and harder audio.',
    downloadHint: 'Better accuracy for difficult audio.'
  }
}

export const MEETING_MODEL_OPTIONS: Array<{
  value: MeetingTranscriptionModel
  label: string
}> = [
  { value: 'small', label: MODEL_DETAILS.small.label },
  { value: 'large-v3-turbo', label: MODEL_DETAILS['large-v3-turbo'].label }
]

export function formatModelBytes(bytes: number | null): string {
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

export function meetingModelLabel(model: MeetingTranscriptionModel): string {
  return MODEL_DETAILS[model].label
}

export function meetingModelDescription(model: MeetingTranscriptionModel): string {
  return MODEL_DETAILS[model].description
}

export function isMeetingModelReady(status: MeetingModelStatus | null): boolean {
  return status?.state === 'ready'
}

export function meetingModelStateLabel(status: MeetingModelStatus | null): string {
  if (!status) return 'Checking'
  if (status.state === 'missing') return 'Not downloaded'
  if (status.state === 'downloading') return 'Downloading'
  if (status.state === 'verifying') return 'Verifying'
  if (status.state === 'ready') {
    if (status.source === 'env') return 'Ready from environment'
    if (status.source === 'resource') return 'Ready from local resources'
    return 'Ready'
  }
  if (status.state === 'failed') return 'Failed'
  if (status.state === 'cancelled') return 'Cancelled'
  return 'Removing'
}

function actionTitle(model: MeetingTranscriptionModel, status: MeetingModelStatus | null): string {
  const size = formatModelBytes(status?.approximateSizeBytes ?? status?.sizeBytes ?? null)
  return `Download ${size}. ${MODEL_DETAILS[model].downloadHint}`
}

interface MeetingModelActionButtonProps {
  model: MeetingTranscriptionModel
  status: MeetingModelStatus | null
  disabled?: boolean
  compact?: boolean
  onDownload: (model: MeetingTranscriptionModel) => Promise<void>
  onCancel: (model: MeetingTranscriptionModel) => Promise<void>
  onRemove?: (model: MeetingTranscriptionModel) => Promise<void>
}

function MeetingModelActionButton({
  model,
  status,
  disabled = false,
  compact = false,
  onDownload,
  onCancel,
  onRemove
}: MeetingModelActionButtonProps): ReactElement {
  const baseClass = cn(
    'focus-ring-red inline-flex shrink-0 items-center justify-center rounded-md border border-border-subtle/80 bg-surface-overlay/70 text-muted-text transition-colors hover:bg-neutral-ink/10 hover:text-neutral-ink disabled:opacity-50',
    compact ? 'h-7 w-7' : 'h-7 gap-1.5 px-2 text-xs'
  )

  if (status?.state === 'downloading') {
    return (
      <button
        type="button"
        className={baseClass}
        disabled={disabled}
        title="Cancel download"
        aria-label={`Cancel ${MODEL_DETAILS[model].label} download`}
        onClick={(event) => {
          event.stopPropagation()
          void onCancel(model)
        }}
      >
        <X className="h-3.5 w-3.5" />
        {!compact && 'Cancel'}
      </button>
    )
  }

  if (status?.state === 'verifying' || status?.state === 'removing') {
    return (
      <span className={cn(baseClass, 'pointer-events-none')} title={meetingModelStateLabel(status)}>
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        {!compact && meetingModelStateLabel(status)}
      </span>
    )
  }

  if (status?.state === 'ready') {
    if (onRemove && status.removable) {
      return (
        <button
          type="button"
          className={baseClass}
          disabled={disabled}
          title="Remove downloaded model"
          aria-label={`Remove ${MODEL_DETAILS[model].label} model`}
          onClick={(event) => {
            event.stopPropagation()
            void onRemove(model)
          }}
        >
          <Trash2 className="h-3.5 w-3.5" />
          {!compact && 'Remove'}
        </button>
      )
    }

    return (
      <span
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center text-emerald-600"
        title={meetingModelStateLabel(status)}
        aria-label={`${MODEL_DETAILS[model].label} is ready`}
      >
        <Check className="h-4 w-4" />
      </span>
    )
  }

  const isRetry = status?.state === 'failed' || status?.state === 'cancelled'
  return (
    <button
      type="button"
      className={cn(baseClass, 'text-neutral-ink')}
      disabled={disabled}
      title={actionTitle(model, status)}
      aria-label={`${isRetry ? 'Retry downloading' : 'Download'} ${MODEL_DETAILS[model].label}`}
      onClick={(event) => {
        event.stopPropagation()
        void onDownload(model)
      }}
    >
      {isRetry ? <RefreshCw className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
      {!compact && (isRetry ? 'Retry' : 'Download')}
    </button>
  )
}

interface MeetingModelDropdownProps {
  selectedModel: MeetingTranscriptionModel
  statuses: MeetingModelStatus[]
  disabled?: boolean
  onSelect: (model: MeetingTranscriptionModel) => void
  onDownload: (model: MeetingTranscriptionModel) => Promise<void>
  onCancel: (model: MeetingTranscriptionModel) => Promise<void>
}

export function MeetingModelDropdown({
  selectedModel,
  statuses,
  disabled = false,
  onSelect,
  onDownload,
  onCancel
}: MeetingModelDropdownProps): ReactElement {
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)
  const selectedStatus = statuses.find((status) => status.id === selectedModel) ?? null

  const openMenu = (): void => {
    if (!buttonRef.current) return
    const rect = buttonRef.current.getBoundingClientRect()
    setPosition({ x: rect.left, y: rect.bottom })
    setIsOpen(true)
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={cn(
          'focus-ring-red flex h-8 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-border-subtle/80 bg-surface-overlay/70 px-2 text-left text-neutral-ink outline-none transition-colors hover:bg-neutral-ink/10',
          disabled && 'cursor-not-allowed opacity-50'
        )}
        disabled={disabled}
        title={meetingModelDescription(selectedModel)}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={openMenu}
      >
        <span className="min-w-0 truncate">{MODEL_DETAILS[selectedModel].label}</span>
        <span className="inline-flex shrink-0 items-center gap-1">
          {selectedStatus?.state === 'downloading' ||
          selectedStatus?.state === 'verifying' ||
          selectedStatus?.state === 'removing' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-maek-red" />
          ) : isMeetingModelReady(selectedStatus) ? (
            <Check className="h-3.5 w-3.5 text-emerald-600" />
          ) : null}
          <ChevronDown
            className={cn('h-4 w-4 text-muted-text transition-transform', isOpen && 'rotate-180')}
          />
        </span>
      </button>

      <FloatingMenu
        isOpen={isOpen}
        position={position}
        onClose={() => setIsOpen(false)}
        anchorRef={buttonRef}
        minWidth={320}
      >
        <div className="grid gap-1 p-1">
          {MEETING_MODEL_OPTIONS.map((option) => {
            const status = statuses.find((item) => item.id === option.value) ?? null
            const selected = selectedModel === option.value
            return (
              <div
                key={option.value}
                className={cn(
                  'flex items-center gap-2 rounded-md px-2 py-2 transition-colors',
                  selected ? 'bg-maek-red/10' : 'hover:bg-neutral-ink/10'
                )}
                role="menuitem"
              >
                <button
                  type="button"
                  className="focus-ring-red min-w-0 flex-1 rounded-md text-left outline-none"
                  onClick={() => {
                    onSelect(option.value)
                    setIsOpen(false)
                  }}
                >
                  <span className="flex items-center gap-2">
                    <span className="font-medium text-neutral-ink">{option.label}</span>
                    <span className="text-[11px] text-muted-text">
                      {meetingModelStateLabel(status)}
                    </span>
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-muted-text">
                    {MODEL_DETAILS[option.value].description}
                  </span>
                </button>
                <MeetingModelActionButton
                  model={option.value}
                  status={status}
                  compact
                  disabled={disabled}
                  onDownload={onDownload}
                  onCancel={onCancel}
                />
              </div>
            )
          })}
        </div>
      </FloatingMenu>
    </>
  )
}

export function MeetingModelSettingsPanel(): ReactElement {
  const { statuses, downloadModel, cancelModelDownload, removeModel, openModelDirectory } =
    useMeetingModelStatuses()

  const statusByModel = useMemo(
    () => new Map(statuses.map((status) => [status.id, status])),
    [statuses]
  )

  async function confirmRemove(model: MeetingTranscriptionModel): Promise<void> {
    const label = MODEL_DETAILS[model].label
    if (!window.confirm(`Remove the downloaded ${label} model from this app?`)) return
    await removeModel(model)
  }

  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-xs uppercase tracking-wider text-muted-text">
            Local Transcription Models
          </h3>
          <p className="mt-1 text-xs text-muted-text">
            Download models for Meeting Notes. Files stay local in app storage.
          </p>
        </div>
        <button
          type="button"
          className="focus-ring-red inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border-subtle/80 bg-surface-overlay/70 px-2 text-xs text-muted-text transition-colors hover:bg-neutral-ink/10 hover:text-neutral-ink"
          title="Open model folder"
          onClick={() => void openModelDirectory()}
        >
          <FolderOpen className="h-3.5 w-3.5" />
          Folder
        </button>
      </div>

      <div className="space-y-2">
        {MEETING_MODEL_OPTIONS.map((option) => {
          const status = statusByModel.get(option.value) ?? null
          return (
            <div
              key={option.value}
              className="rounded-lg border border-border-subtle/70 bg-surface-overlay/45 p-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-neutral-ink">{option.label}</span>
                    <span className="text-xs text-muted-text">
                      {meetingModelStateLabel(status)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-text">
                    {MODEL_DETAILS[option.value].description}
                  </p>
                  <p className="mt-1 text-[11px] text-muted-text">
                    {formatModelBytes(status?.sizeBytes ?? status?.approximateSizeBytes ?? null)}
                  </p>
                </div>
                <MeetingModelActionButton
                  model={option.value}
                  status={status}
                  onDownload={downloadModel}
                  onCancel={cancelModelDownload}
                  onRemove={confirmRemove}
                />
              </div>

              {status?.progress && (
                <div className="mt-3 grid gap-1" aria-live="polite">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-muted-text">
                    <span>{formatModelBytes(status.progress.receivedBytes)} downloaded</span>
                    <span>
                      {status.progress.percent === null
                        ? 'In progress'
                        : `${Math.round(status.progress.percent)}%`}
                    </span>
                  </div>
                  <div
                    className="h-1.5 overflow-hidden rounded-full bg-neutral-ink/10"
                    aria-label={
                      status.progress.percent === null
                        ? 'Model download in progress'
                        : `Model download ${Math.round(status.progress.percent)} percent complete`
                    }
                  >
                    <div
                      className="h-full rounded-full bg-maek-red transition-all"
                      style={{ width: `${status.progress.percent ?? 15}%` }}
                    />
                  </div>
                </div>
              )}

              {status?.error && (
                <p className="mt-2 text-xs text-maek-red" role="status">
                  {status.error}
                </p>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

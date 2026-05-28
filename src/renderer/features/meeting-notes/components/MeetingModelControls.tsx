import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import {
  Check,
  ChevronDown,
  Download,
  FolderOpen,
  HardDrive,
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

interface TriviaQuiz {
  question: string
  answer: string | number
}

interface TriviaSequence {
  startedAt: number
  startIndex: number
  spacing: number
}

const DOWNLOAD_PROMPTS = [
  'Downloading the local model.',
  'Still downloading. A quick warm-up while you wait.',
  'Keeping the model local takes a moment.',
  'Almost there. Local transcription is getting ready.'
]

const TRIVIA_SPACINGS = [1, 3, 7, 9, 11]

const TRIVIA_QUIZZES: TriviaQuiz[] = [
  { question: 'What planet is known as the Red Planet?', answer: 'Mars' },
  { question: 'What gas do plants absorb from the air?', answer: 'Carbon dioxide' },
  { question: 'What shape has three sides?', answer: 'Triangle' },
  { question: 'What do we call frozen water?', answer: 'Ice' },
  { question: 'What instrument has black and white keys?', answer: 'Piano' },
  { question: 'What is the largest ocean on Earth?', answer: 'Pacific' },
  { question: 'What is the capital of France?', answer: 'Paris' },
  { question: 'What is the capital of Japan?', answer: 'Tokyo' },
  { question: 'What is the main language of Brazil?', answer: 'Portuguese' },
  { question: 'What currency is used in Japan?', answer: 'Yen' },
  { question: 'What is the hardest natural mineral?', answer: 'Diamond' },
  { question: 'What is the chemical symbol for water?', answer: 'H2O' },
  { question: 'What force keeps planets in orbit?', answer: 'Gravity' },
  { question: 'What is the center of an atom called?', answer: 'Nucleus' },
  { question: 'What organ pumps blood through the body?', answer: 'Heart' },
  { question: 'What part of the body controls thought?', answer: 'Brain' },
  { question: 'What color do you get by mixing red and blue?', answer: 'Purple' },
  { question: 'What color do you get by mixing blue and yellow?', answer: 'Green' },
  { question: 'What device measures temperature?', answer: 'Thermometer' },
  { question: 'What device shows direction with a needle?', answer: 'Compass' },
  { question: 'What do we call molten rock from a volcano?', answer: 'Lava' },
  { question: 'What is the study of stars and space called?', answer: 'Astronomy' },
  { question: 'What is the study of living things called?', answer: 'Biology' },
  { question: 'What sport uses a puck?', answer: 'Hockey' },
  { question: 'What board game has kings and queens?', answer: 'Chess' },
  { question: 'What is the chemical symbol for gold?', answer: 'Au' },
  { question: 'What is the tallest mountain on Earth?', answer: 'Everest' },
  { question: 'What is the longest river in the world?', answer: 'Nile' },
  { question: 'What is the largest desert on Earth?', answer: 'Antarctica' },
  { question: 'What layer of Earth is liquid and metallic?', answer: 'Outer core' },
  { question: 'What process turns liquid water into vapor?', answer: 'Evaporation' },
  { question: 'What process do plants use to make sugar?', answer: 'Photosynthesis' },
  { question: 'What molecule carries genetic information?', answer: 'DNA' },
  { question: 'What cell structure makes most ATP?', answer: 'Mitochondria' },
  { question: 'What blood cells carry oxygen?', answer: 'Red blood cells' },
  { question: 'What type of wave is sound?', answer: 'Mechanical' },
  { question: 'What is the SI unit of force?', answer: 'Newton' },
  { question: 'What is the SI unit of electric current?', answer: 'Ampere' },
  { question: 'What particle has a negative charge?', answer: 'Electron' },
  { question: 'What bond shares electron pairs?', answer: 'Covalent' },
  { question: 'What number is the base of the binary system?', answer: 2 },
  { question: 'What is the slope of a horizontal line?', answer: 0 },
  { question: 'What literary device compares using like or as?', answer: 'Simile' },
  { question: 'What economic term means a general rise in prices?', answer: 'Inflation' },
  { question: 'What branch of government interprets laws?', answer: 'Judicial' },
  { question: 'What principle explains pressure in a moving fluid?', answer: 'Bernoulli' },
  { question: 'What equation relates energy and mass?', answer: 'E=mc^2' },
  { question: 'What theorem links sides in a right triangle?', answer: 'Pythagorean theorem' },
  { question: 'What law says entropy tends to increase?', answer: 'Second law' },
  { question: 'What algorithm finds shortest paths with nonnegative weights?', answer: 'Dijkstra' }
]

function createTriviaSequence(): TriviaSequence {
  return {
    startedAt: Date.now(),
    startIndex: Math.floor(Math.random() * TRIVIA_QUIZZES.length),
    spacing: TRIVIA_SPACINGS[Math.floor(Math.random() * TRIVIA_SPACINGS.length)]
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

export function isMeetingModelDownloaded(status: MeetingModelStatus | null): boolean {
  return status?.state === 'ready' && status.source === 'userData'
}

export function meetingModelStateLabel(status: MeetingModelStatus | null): string {
  if (!status) return 'Checking'
  if (status.state === 'missing') return 'Not downloaded'
  if (status.state === 'downloading') return 'Downloading'
  if (status.state === 'verifying') return 'Verifying'
  if (status.state === 'ready') {
    if (status.source === 'env') return 'Available from environment'
    if (status.source === 'resource') return 'Bundled with app'
    return 'Downloaded'
  }
  if (status.state === 'failed') return 'Failed'
  if (status.state === 'cancelled') return 'Cancelled'
  return 'Removing'
}

function actionTitle(model: MeetingTranscriptionModel, status: MeetingModelStatus | null): string {
  const size = formatModelBytes(status?.approximateSizeBytes ?? status?.sizeBytes ?? null)
  return `Download ${size}. ${MODEL_DETAILS[model].downloadHint}`
}

export function MeetingModelProgressDetails({
  status
}: {
  status: MeetingModelStatus
}): ReactElement | null {
  const [now, setNow] = useState(() => Date.now())
  const [triviaSequence, setTriviaSequence] = useState(() => createTriviaSequence())
  const isDownloading = status.state === 'downloading'
  const cycleMs = 10_000
  const elapsed = Math.max(0, now - triviaSequence.startedAt)
  const promptIndex = Math.floor(elapsed / 7000) % DOWNLOAD_PROMPTS.length
  const stepIndex = Math.floor(elapsed / cycleMs)
  const problemIndex =
    (triviaSequence.startIndex + stepIndex * triviaSequence.spacing) % TRIVIA_QUIZZES.length
  const revealAnswer = elapsed % cycleMs >= 7000
  const quiz = TRIVIA_QUIZZES[problemIndex]

  useEffect(() => {
    if (!isDownloading) return undefined
    const sequence = createTriviaSequence()
    setTriviaSequence(sequence)
    setNow(sequence.startedAt)
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [status.id, isDownloading])

  return (
    <div className="mt-1 rounded-md bg-surface-overlay/70 p-2 text-[11px] text-muted-text">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex min-w-0 items-center gap-1.5">
          {(status.state === 'downloading' ||
            status.state === 'verifying' ||
            status.state === 'removing') && (
            <Loader2 className="h-3 w-3 shrink-0 animate-spin text-maek-red" />
          )}
          <span className="truncate">{meetingModelStateLabel(status)}</span>
        </span>
        <span className="shrink-0">
          {status.progress?.percent === null
            ? formatModelBytes(status.progress.receivedBytes)
            : status.progress
              ? `${Math.round(status.progress.percent)}%`
              : formatModelBytes(status.sizeBytes ?? status.approximateSizeBytes)}
        </span>
      </div>

      {status.progress && (
        <>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span>{formatModelBytes(status.progress.receivedBytes)}</span>
            <span>
              {status.progress.totalBytes
                ? formatModelBytes(status.progress.totalBytes)
                : 'Unknown total'}
            </span>
          </div>
          <div
            className="mt-1 h-1.5 overflow-hidden rounded-full bg-neutral-ink/10"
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
        </>
      )}

      {isDownloading && (
        <div className="mt-2 rounded-md border border-border-subtle/60 bg-surface/45 p-2">
          <div className="truncate">{DOWNLOAD_PROMPTS[promptIndex]}</div>
          <div className="mt-1 truncate">This can get boring, so I prepared a quick warm-up.</div>
          <div className="mt-1 grid grid-cols-[minmax(0,1fr)_minmax(3rem,40%)] items-center gap-3 text-neutral-ink">
            <span className="min-w-0 truncate" title={quiz.question}>
              {quiz.question}
            </span>
            <span
              className="min-w-0 truncate text-right font-mono"
              title={revealAnswer ? String(quiz.answer) : undefined}
            >
              {revealAnswer ? quiz.answer : '...'}
            </span>
          </div>
        </div>
      )}

      {status.error && <div className="mt-1 text-maek-red">{status.error}</div>}
    </div>
  )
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

  if (status && isMeetingModelDownloaded(status)) {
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

  if (status?.state === 'ready') {
    return (
      <span
        className={cn(
          baseClass,
          'pointer-events-none border-transparent bg-transparent text-muted-text'
        )}
        title={meetingModelStateLabel(status)}
        aria-label={`${MODEL_DETAILS[model].label} is ${meetingModelStateLabel(status)}`}
      >
        <HardDrive className="h-3.5 w-3.5" />
        {!compact && meetingModelStateLabel(status)}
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
          ) : isMeetingModelDownloaded(selectedStatus) ? (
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

              {status &&
                (status.progress ||
                  status.state === 'downloading' ||
                  status.state === 'verifying' ||
                  status.state === 'failed') && <MeetingModelProgressDetails status={status} />}
            </div>
          )
        })}
      </div>
    </section>
  )
}

import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react'
import { Clipboard, ClipboardCheck, FileAudio, Mic, Trash2 } from 'lucide-react'
import { Button, useToast } from '@renderer/shared/components'
import { getDisplayName } from '../../editor/utils/displayName'
import type { TabItem } from '../../editor/types'
import type { MeetingArtifactSummary, MeetingRecordSummary } from '@shared/meeting-notes'

interface MeetingNoteActionsProps {
  tab: TabItem
}

function formatDuration(ms: number): string {
  if (ms <= 0) return 'Unknown duration'
  const totalSeconds = Math.floor(ms / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function MeetingNoteActions({ tab }: MeetingNoteActionsProps): ReactElement {
  const { showToast } = useToast()
  const [artifactSummary, setArtifactSummary] = useState<MeetingArtifactSummary | null>(null)
  const [isOpening, setIsOpening] = useState(false)
  const [deletingRecordPath, setDeletingRecordPath] = useState<string | null>(null)
  const [copyingRecordPath, setCopyingRecordPath] = useState<string | null>(null)
  const [copiedRecordPath, setCopiedRecordPath] = useState<string | null>(null)
  const meetingTitle = useMemo(() => getDisplayName(tab.name), [tab.name])

  const refreshArtifactSummary = useCallback(() => {
    void window.api.meetingNotes
      .getArtifactSummary({ meetingFolderPath: tab.id, meetingTitle })
      .then((result) => {
        if (result.success) setArtifactSummary(result.summary)
      })
  }, [meetingTitle, tab.id])

  useEffect(() => {
    let cancelled = false
    void window.api.meetingNotes
      .getArtifactSummary({ meetingFolderPath: tab.id, meetingTitle })
      .then((result) => {
        if (!cancelled && result.success) setArtifactSummary(result.summary)
      })

    const unsubscribe = window.api.meetingNotes.onRecordingStatusChanged((nextStatus) => {
      if (nextStatus.meetingFolderPath === tab.id) {
        refreshArtifactSummary()
      }
    })
    const unsubscribeTranscription = window.api.meetingNotes.onTranscriptionStatusChanged(
      (nextStatus) => {
        if (nextStatus.meetingFolderPath === tab.id) {
          refreshArtifactSummary()
        }
      }
    )

    return () => {
      cancelled = true
      unsubscribe()
      unsubscribeTranscription()
    }
  }, [meetingTitle, refreshArtifactSummary, tab.id])

  async function handleOpenRecording(): Promise<void> {
    setIsOpening(true)
    try {
      const result = await window.api.meetingNotes.openRecordingWindow({
        meetingFolderPath: tab.id,
        meetingTitle
      })
      if (!result.success) {
        showToast(result.error, 'error')
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Failed to open recording window', 'error')
    } finally {
      setIsOpening(false)
    }
  }

  async function handleOpenRecord(record: MeetingRecordSummary): Promise<void> {
    setIsOpening(true)
    try {
      const result = await window.api.meetingNotes.openRecordingWindow({
        meetingFolderPath: tab.id,
        meetingTitle,
        recordFolderPath: record.folderPath
      })
      if (!result.success) showToast(result.error, 'error')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Failed to open recording window', 'error')
    } finally {
      setIsOpening(false)
    }
  }

  async function handleDeleteRecord(record: MeetingRecordSummary): Promise<void> {
    const confirmed = window.confirm(
      `Move "${record.name}" and its audio/transcript files to Trash?`
    )
    if (!confirmed) return

    setDeletingRecordPath(record.folderPath)
    try {
      const result = await window.api.meetingNotes.deleteRecord({
        meetingFolderPath: tab.id,
        recordFolderPath: record.folderPath
      })
      if (!result.success) {
        showToast(result.error, 'error')
        return
      }
      setArtifactSummary((current) =>
        current
          ? {
              ...current,
              records: current.records.filter((item) => item.folderPath !== record.folderPath),
              recordings: current.recordings.filter((item) => item.path !== record.audioPath),
              transcripts: current.transcripts.filter((item) => item.path !== record.transcriptPath)
            }
          : current
      )
      refreshArtifactSummary()
      showToast('Recording moved to Trash', 'success')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Failed to delete recording', 'error')
    } finally {
      setDeletingRecordPath(null)
    }
  }

  async function handleCopyTranscript(record: MeetingRecordSummary): Promise<void> {
    if (!record.transcriptPath) return

    setCopyingRecordPath(record.folderPath)
    try {
      const result = await window.api.meetingNotes.copyTranscriptText({
        meetingFolderPath: tab.id,
        recordFolderPath: record.folderPath
      })
      if (!result.success) {
        showToast(result.error, 'error')
        return
      }

      setCopiedRecordPath(record.folderPath)
      window.setTimeout(() => {
        setCopiedRecordPath((current) => (current === record.folderPath ? null : current))
      }, 1600)
      showToast('Transcript copied', 'success')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Failed to copy transcript', 'error')
    } finally {
      setCopyingRecordPath(null)
    }
  }

  return (
    <div className="shrink-0 px-8 pt-2 pb-2">
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          onClick={() => void handleOpenRecording()}
          disabled={isOpening}
          className="h-8 px-3 bg-maek-red text-white hover:bg-maek-red/90"
        >
          <Mic className="w-3.5 h-3.5" />
          Record
        </Button>
      </div>
      {(artifactSummary?.records.length ?? 0) > 0 && (
        <div className="mt-2 grid gap-1.5">
          {artifactSummary?.records.map((record) => (
            <div
              key={record.folderPath}
              className="flex h-10 items-center gap-1 rounded-md border border-border-subtle bg-surface-overlay px-2 text-xs text-muted-text transition-colors hover:bg-neutral-ink/5 hover:text-neutral-ink"
            >
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-2 rounded px-1 text-left disabled:opacity-50"
                onClick={() => void handleOpenRecord(record)}
                disabled={isOpening || deletingRecordPath === record.folderPath}
              >
                <FileAudio className="h-3.5 w-3.5 shrink-0 text-maek-red" />
                <span className="min-w-0 flex-1 truncate text-neutral-ink">{record.name}</span>
                <span className="shrink-0">{formatDuration(record.durationMs)}</span>
                <span className="shrink-0">
                  {record.transcriptPath ? 'Transcript ready' : 'No transcript'}
                </span>
              </button>
              {record.transcriptPath && (
                <button
                  type="button"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-text transition-colors hover:bg-neutral-ink/10 hover:text-neutral-ink disabled:opacity-50"
                  title="Copy transcript"
                  aria-label={`Copy transcript for ${record.name}`}
                  disabled={
                    isOpening ||
                    deletingRecordPath === record.folderPath ||
                    copyingRecordPath === record.folderPath
                  }
                  onClick={() => void handleCopyTranscript(record)}
                >
                  {copiedRecordPath === record.folderPath ? (
                    <ClipboardCheck className="h-3.5 w-3.5 text-maek-red" />
                  ) : (
                    <Clipboard className="h-3.5 w-3.5" />
                  )}
                </button>
              )}
              <button
                type="button"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-text transition-colors hover:bg-maek-red/10 hover:text-maek-red disabled:opacity-50"
                title="Delete recording"
                aria-label={`Delete ${record.name}`}
                disabled={isOpening || deletingRecordPath === record.folderPath}
                onClick={() => void handleDeleteRecord(record)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

import { useCallback } from 'react'
import { useToast } from '@renderer/shared/components'
import { join } from '@renderer/lib/pathUtils'
import { useTabStore } from '@renderer/features/editor/stores/tabStore'
import { createMeetingTabOpenPayload } from '@renderer/features/editor/utils/readFileView'
import { useWorkspaceStore } from '../../explorer/stores/workspaceStore'

interface MeetingNoteOperations {
  createMeetingNote: (parentDir: string | null) => Promise<string | null>
}

const MAX_AUTO_INCREMENT = 99
const MEETING_MARKER_FILE = '.maek-meeting.json'

function formatLocalDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function buildMeetingNoteTemplate(title: string, createdAt: Date): string {
  return `---
type: meeting
title: "${title}"
created: "${createdAt.toISOString()}"
recording: null
transcript: artifacts/transcript.raw.json
---

## Notes


## Transcript

No transcript yet.
`
}

function getParentName(path: string): string {
  const parts = path.split('/').filter(Boolean)
  return parts[parts.length - 1] ?? ''
}

export function useMeetingNoteOperations(): MeetingNoteOperations {
  const { showToast } = useToast()

  const createMeetingNote = useCallback(
    async (parentDir: string | null): Promise<string | null> => {
      const rootPath = useWorkspaceStore.getState().rootPath
      if (!rootPath) {
        showToast('No workspace open', 'error')
        return null
      }

      const parent = parentDir && parentDir.length > 0 ? parentDir : rootPath
      const createdAt = new Date()
      const datePrefix = formatLocalDate(createdAt)
      const baseTitle = `${datePrefix} Meeting`

      for (let counter = 1; counter <= MAX_AUTO_INCREMENT; counter++) {
        const title = counter === 1 ? baseTitle : `${baseTitle} ${counter}`
        const meetingFolderPath = join(parent, title)
        const notePath = join(meetingFolderPath, 'note.md')
        const markerPath = join(meetingFolderPath, MEETING_MARKER_FILE)

        const folderResult = await window.api.createFolder(meetingFolderPath)
        if (!folderResult.success) {
          if (folderResult.error === 'Folder already exists') continue
          showToast(folderResult.error, 'error')
          return null
        }

        const writeResult = await window.api.writeFile(
          notePath,
          buildMeetingNoteTemplate(title, createdAt),
          { createOnly: true }
        )
        if (!writeResult.success) {
          showToast(writeResult.error, 'error')
          return null
        }

        const markerResult = await window.api.writeFile(
          markerPath,
          `${JSON.stringify({ version: 1, type: 'meeting' }, null, 2)}\n`,
          { createOnly: true }
        )
        if (!markerResult.success) {
          showToast(markerResult.error, 'error')
          return null
        }

        await useWorkspaceStore.getState().rescanWorkspace()
        useWorkspaceStore.getState().setFocusNodeId(meetingFolderPath)

        const payload = await createMeetingTabOpenPayload(meetingFolderPath)
        if (payload) {
          useTabStore
            .getState()
            .openTab(meetingFolderPath, title, getParentName(parent), payload, false)
        }

        showToast(`Meeting note "${title}" created`, 'success')
        return meetingFolderPath
      }

      showToast('Could not find a free name for the new meeting note', 'error')
      return null
    },
    [showToast]
  )

  return { createMeetingNote }
}

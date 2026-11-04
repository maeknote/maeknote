import { useCallback, useRef, type ReactElement } from 'react'
import { cn } from '@renderer/lib/utils'
import { FileNameLabel, useToast } from '@renderer/shared/components'
import { useTabStore } from '@renderer/features/editor/stores/tabStore'
import { useWorkspaceStore } from '../stores/workspaceStore'

export const ALL_NOTES_NAME = 'All notes'

interface AllNotesRowProps {
  rootPath: string
}

/**
 * The workspace database: every note with frontmatter in the workspace, opened
 * like a database folder. One per workspace, always first in Files. The root
 * manifest is created on the first open.
 */
export function AllNotesRow({ rootPath }: AllNotesRowProps): ReactElement {
  const { showToast } = useToast()
  const setFileOpenIntent = useWorkspaceStore((s) => s.setFileOpenIntent)
  const isActive = useTabStore((s) => s.activeTabId === rootPath)
  const creating = useRef(false)

  const open = useCallback(
    async (mode: 'preview' | 'pin') => {
      const { databases, setDatabases } = useWorkspaceStore.getState()
      if (!databases.some((db) => !db.folderPath.split('/').some(Boolean))) {
        if (creating.current) return
        creating.current = true
        try {
          const result = await window.api.databaseEnsureWorkspace(rootPath)
          if (!result.success) {
            showToast(result.error, 'error')
            return
          }
          const latest = useWorkspaceStore.getState().databases
          if (!latest.some((db) => db.id === result.database.id))
            setDatabases([...latest, result.database])
        } finally {
          creating.current = false
        }
      }
      setFileOpenIntent({
        fileId: rootPath,
        fileName: ALL_NOTES_NAME,
        parentName: '',
        mode,
        kind: 'database'
      })
    },
    [rootPath, setFileOpenIntent, showToast]
  )

  return (
    <div
      role="button"
      tabIndex={0}
      title="Every note with properties in this workspace"
      className={cn(
        'flex items-center h-7 px-2 shrink-0 cursor-pointer select-none text-sm transition-colors',
        isActive ? 'bg-maek-red/10 text-maek-red' : 'text-neutral-ink hover:bg-surface-overlay'
      )}
      onClick={() => void open('preview')}
      onDoubleClick={() => void open('pin')}
      onKeyDown={(e) => {
        if (e.key === 'Enter') void open('pin')
      }}
    >
      <span className="w-4 h-4 shrink-0" />
      <FileNameLabel fileName={ALL_NOTES_NAME} typeLabel="Database" className="ml-1" />
    </div>
  )
}

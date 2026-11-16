import { useCallback, type ReactElement } from 'react'
import { cn } from '@renderer/lib/utils'
import { Table2 } from 'lucide-react'
import { useTabStore } from '@renderer/features/editor/stores/tabStore'
import { useWorkspaceStore } from '../stores/workspaceStore'

export const ALL_NOTES_NAME = 'All notes'

interface AllNotesRowProps {
  rootPath: string
}

/**
 * The workspace database: every note with frontmatter in the workspace, opened
 * as a single table. One per workspace, listed with the workspace tools
 * (under Search), not in Files, since it is not a file. The root
 * manifest is created on the first open; the table adds columns for new keys
 * each time it mounts (DatabaseViewContainer).
 */
export function AllNotesRow({ rootPath }: AllNotesRowProps): ReactElement {
  const setFileOpenIntent = useWorkspaceStore((s) => s.setFileOpenIntent)
  const isActive = useTabStore((s) => s.activeTabId === rootPath)

  const open = useCallback(
    (mode: 'preview' | 'pin') => {
      const openTab = (): void =>
        setFileOpenIntent({
          fileId: rootPath,
          fileName: ALL_NOTES_NAME,
          parentName: '',
          mode,
          kind: 'database'
        })
      openTab()
    },
    [rootPath, setFileOpenIntent]
  )

  // Same shape as the Search and Add new rows: a workspace-wide tool, not a file.
  return (
    <button
      type="button"
      title="Every note with properties in this workspace"
      className={cn(
        'w-full h-8 px-2 rounded-md flex items-center gap-2 text-sm transition-colors',
        isActive
          ? 'bg-surface-overlay text-neutral-ink'
          : 'text-muted-text hover:text-neutral-ink hover:bg-surface-overlay'
      )}
      onClick={() => void open('preview')}
      onDoubleClick={() => void open('pin')}
    >
      <Table2 size={15} className="shrink-0" />
      <span>{ALL_NOTES_NAME}</span>
    </button>
  )
}

/**
 * DatabaseViewContainer - Routes to the active view (Table, Kanban, Timeline, Calendar)
 * and provides a view switcher in the header.
 *
 * Each child view manages its own data loading via useDatabaseView. The container
 * only owns the view type state and persists it to SQLite via the updateViewType IPC.
 */

import { useCallback, useMemo, useState, type ReactElement } from 'react'
import { Loader2 } from 'lucide-react'
import type { DatabaseViewType } from '@shared/types'
import { useWorkspaceStore } from '../explorer/stores/workspaceStore'
import { ViewSwitcher } from './components/ViewSwitcher'
import { DatabaseTableView } from './DatabaseTableView'
import { DatabaseKanbanView } from './DatabaseKanbanView'
import { DatabaseCalendarView } from './DatabaseCalendarView'
import { DatabaseTimelineView } from './DatabaseTimelineView'

interface DatabaseViewContainerProps {
  databaseFolderPath: string
}

/** Convert an absolute folder path to the workspace-relative form stored in SQLite. */
function toRelativeFolderPath(rootPath: string, absolutePath: string): string {
  if (absolutePath === rootPath) return ''
  if (absolutePath.startsWith(`${rootPath}/`)) {
    return absolutePath.slice(rootPath.length + 1)
  }
  return absolutePath
}

export function DatabaseViewContainer({
  databaseFolderPath
}: DatabaseViewContainerProps): ReactElement {
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const databases = useWorkspaceStore((s) => s.databases)

  const meta = useMemo(() => {
    if (!rootPath) return null
    const relative = toRelativeFolderPath(rootPath, databaseFolderPath)
    return databases.find((d) => d.folderPath === relative) ?? null
  }, [rootPath, databaseFolderPath, databases])

  // `switchingTo` gates mounting of the target view until the IPC round trip
  // completes. Without this gate, the new view would mount while `meta.viewConfig`
  // is still projected from the OLD view type — hydration would seed empty state
  // and the persist effect would overwrite the target view's own saved config on
  // disk. Tradeoff: a short loader during the switch, but no data loss.
  const [switchingTo, setSwitchingTo] = useState<DatabaseViewType | null>(null)
  const activeView = switchingTo ?? meta?.viewType ?? 'table'

  const handleViewChange = useCallback(
    async (viewType: DatabaseViewType) => {
      if (!rootPath || !meta || meta.viewType === viewType) return
      setSwitchingTo(viewType)
      try {
        // Pass undefined so the stored per-view record is preserved — only the
        // active view_type flips. Each view's own slot is untouched and will
        // be rehydrated when its view mounts.
        await window.api.databaseUpdateViewType(rootPath, meta.id, viewType, undefined)
        const result = await window.api.databaseGetAll(rootPath)
        if (result.success) {
          useWorkspaceStore.getState().setDatabases(result.databases)
        }
      } finally {
        setSwitchingTo(null)
      }
    },
    [rootPath, meta]
  )

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <ViewSwitcher activeView={activeView} onViewChange={handleViewChange} />
      <div className="flex-1 overflow-hidden">
        {switchingTo ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-text" />
          </div>
        ) : (
          <>
            {activeView === 'table' && (
              <DatabaseTableView databaseFolderPath={databaseFolderPath} />
            )}
            {activeView === 'kanban' && (
              <DatabaseKanbanView databaseFolderPath={databaseFolderPath} />
            )}
            {activeView === 'calendar' && (
              <DatabaseCalendarView databaseFolderPath={databaseFolderPath} />
            )}
            {activeView === 'timeline' && (
              <DatabaseTimelineView databaseFolderPath={databaseFolderPath} />
            )}
          </>
        )}
      </div>
    </div>
  )
}

/**
 * DatabaseViewContainer - Routes to the active view (Table, Kanban, Timeline, Calendar)
 * and provides a view switcher in the header.
 *
 * Each child view manages its own data loading via useDatabaseView. The container
 * only owns the view type state and persists it to SQLite via the updateViewType IPC.
 */

import { useCallback, useMemo, useRef, useState, type ReactElement } from 'react'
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

  // Track an optimistic override; reset to null once the registry catches up.
  const [optimisticView, setOptimisticView] = useState<DatabaseViewType | null>(null)
  const activeView = optimisticView ?? meta?.viewType ?? 'table'
  const prevMetaViewRef = useRef(meta?.viewType)
  if (meta?.viewType !== prevMetaViewRef.current) {
    prevMetaViewRef.current = meta?.viewType
    if (optimisticView && meta?.viewType === optimisticView) {
      setOptimisticView(null)
    }
  }

  const handleViewChange = useCallback(
    async (viewType: DatabaseViewType) => {
      setOptimisticView(viewType)
      if (!rootPath || !meta) return
      // Preserve the existing viewConfig on type switches — the IPC wipes
      // view_config_json to NULL when viewConfig is undefined, which would
      // destroy persisted per-view settings (table's columnOrder / sort /
      // filter, kanban's laneColors, etc.) every time the user toggles views.
      await window.api.databaseUpdateViewType(rootPath, meta.id, viewType, meta.viewConfig)
      // Refresh the registry so other components see the updated viewType
      const result = await window.api.databaseGetAll(rootPath)
      if (result.success) {
        useWorkspaceStore.getState().setDatabases(result.databases)
      }
    },
    [rootPath, meta]
  )

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <ViewSwitcher activeView={activeView} onViewChange={handleViewChange} />
      <div className="flex-1 overflow-hidden">
        {activeView === 'table' && <DatabaseTableView databaseFolderPath={databaseFolderPath} />}
        {activeView === 'kanban' && <DatabaseKanbanView databaseFolderPath={databaseFolderPath} />}
        {activeView === 'calendar' && <DatabaseCalendarView databaseFolderPath={databaseFolderPath} />}
        {activeView === 'timeline' && <DatabaseTimelineView databaseFolderPath={databaseFolderPath} />}
      </div>
    </div>
  )
}

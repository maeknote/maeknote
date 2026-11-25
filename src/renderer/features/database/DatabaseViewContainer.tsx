import { Button } from '@renderer/shared/components'
/**
 * DatabaseViewContainer - Routes to the active view (Table, Kanban, Timeline, Calendar)
 * and provides a view switcher in the header.
 *
 * Each child view manages its own data loading via useDatabaseView. The container
 * only owns the active view id state and persists it to SQLite via view IPC.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import { Loader2 } from 'lucide-react'
import type { DatabaseSyncProgressEvent, DatabaseCustomViewType } from '@shared/types'
import { isWorkspaceDatabase } from '@shared/workspaceDatabase'
import { useWorkspaceStore } from '../explorer/stores/workspaceStore'
import { primeDatabaseRows } from './hooks/useDatabaseView'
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

  // All notes: add columns for keys that appeared since it was last opened.
  const isAllNotes = databaseFolderPath === rootPath || (meta !== null && isWorkspaceDatabase(meta))
  const [ensureError, setEnsureError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [progress, setProgress] = useState<DatabaseSyncProgressEvent | null>(null)
  useEffect(
    () =>
      window.api.onDatabaseSyncProgress((event) => {
        if (!meta || event.databaseId === meta.id) setProgress(event)
      }),
    [meta]
  )
  const [showFinding, setShowFinding] = useState(false)
  useEffect(() => {
    setShowFinding(false)
    const timer = setTimeout(() => setShowFinding(true), 300)
    return () => clearTimeout(timer)
  }, [databaseFolderPath, attempt])
  useEffect(() => {
    if (!rootPath || !isAllNotes || meta) return
    let cancelled = false
    void window.api.databaseEnsureWorkspace(rootPath).then(async (result) => {
      if (cancelled) return
      if (!result.success) {
        setEnsureError(result.error)
        return
      }
      const stored = await window.api.databaseGetRows(rootPath, result.database.id)
      if (cancelled) return
      if (stored.success) primeDatabaseRows(rootPath, result.database.id, stored.rows)
      setEnsureError(null)
      const { databases, setDatabases } = useWorkspaceStore.getState()
      setDatabases([...databases.filter((db) => db.id !== result.database.id), result.database])
    })
    return () => {
      cancelled = true
    }
  }, [rootPath, isAllNotes, meta, attempt])

  const switchQueue = useRef(Promise.resolve())
  const intent = useRef(0)
  const [switchError, setSwitchError] = useState<string | null>(null)
  const [switchingToViewId, setSwitchingToViewId] = useState<string | null>(null)
  const activeViewDefinition =
    meta?.views.find((view) => view.id === (switchingToViewId ?? meta.activeViewId)) ??
    meta?.views[0]
  const activeView = activeViewDefinition?.type ?? 'table'

  const replaceDatabaseInStore = useCallback(
    (databaseId: string, database: NonNullable<typeof meta>) => {
      useWorkspaceStore
        .getState()
        .setDatabases(
          useWorkspaceStore.getState().databases.map((d) => (d.id === databaseId ? database : d))
        )
    },
    []
  )

  const handleViewChange = useCallback(
    async (viewId: string) => {
      if (!rootPath || !meta) return
      const request = ++intent.current
      setSwitchingToViewId(viewId)
      setSwitchError(null)
      // Child views read viewConfig from the registry; update it with the intent too.
      const selected = meta.views.find((view) => view.id === viewId)
      if (selected)
        replaceDatabaseInStore(meta.id, {
          ...meta,
          activeViewId: viewId,
          viewType: selected.type,
          viewConfig: { type: selected.type, config: selected.config }
        } as typeof meta)
      switchQueue.current = switchQueue.current
        .catch(() => undefined)
        .then(async () => {
          try {
            const result = await window.api.databaseSetActiveView(rootPath, meta.id, viewId)
            if (!result.success) throw new Error(result.error)
            if (request === intent.current) replaceDatabaseInStore(meta.id, result.database)
          } catch (error) {
            if (request === intent.current) {
              const saved = await window.api.databaseGetAll(rootPath)
              const database = saved.success
                ? saved.databases.find((entry) => entry.id === meta.id)
                : null
              replaceDatabaseInStore(meta.id, database ?? meta)
              setSwitchError(error instanceof Error ? error.message : 'Failed to switch view')
            }
          } finally {
            if (request === intent.current) setSwitchingToViewId(null)
          }
        })
      await switchQueue.current
    },
    [rootPath, meta, replaceDatabaseInStore]
  )

  const handleCreateView = useCallback(
    async (type: DatabaseCustomViewType) => {
      if (!rootPath || !meta) return
      const result = await window.api.databaseCreateView(rootPath, meta.id, type)
      if (result.success) {
        replaceDatabaseInStore(meta.id, result.database)
      }
    },
    [rootPath, meta, replaceDatabaseInStore]
  )

  const handleRenameView = useCallback(
    async (viewId: string, name: string) => {
      if (!rootPath || !meta) return
      const result = await window.api.databaseUpdateView(rootPath, meta.id, viewId, { name })
      if (result.success) {
        replaceDatabaseInStore(meta.id, result.database)
      }
    },
    [rootPath, meta, replaceDatabaseInStore]
  )

  const handleDeleteView = useCallback(
    async (viewId: string) => {
      if (!rootPath || !meta) return
      const result = await window.api.databaseDeleteView(rootPath, meta.id, viewId)
      if (result.success) {
        replaceDatabaseInStore(meta.id, result.database)
      }
    },
    [rootPath, meta, replaceDatabaseInStore]
  )

  if (!meta) {
    return (
      <div className="flex h-full items-center justify-center">
        <div
          aria-live="polite"
          aria-busy={!ensureError}
          className="text-sm text-muted-text text-center"
        >
          {ensureError ? (
            <>
              <p>Could not index notes.</p>
              <p>{ensureError}</p>
              <Button
                size="compact"
                variant="ghost"
                onClick={() => {
                  setEnsureError(null)
                  setAttempt((n) => n + 1)
                }}
              >
                Try again
              </Button>
            </>
          ) : showFinding ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin mx-auto" />
              <p>
                {progress?.phase === 'indexing'
                  ? `Indexing notes… ${progress.done.toLocaleString()} of ${progress.total.toLocaleString()}`
                  : `Finding notes… ${progress?.done.toLocaleString() ?? '0'} found`}
              </p>
              {progress?.phase === 'indexing' && (
                <>
                  <div
                    role="progressbar"
                    aria-label="Indexing notes"
                    aria-valuenow={progress.done}
                    aria-valuemax={progress.total}
                    className="h-0.5 w-64 bg-surface-overlay"
                  >
                    <div
                      className="h-full bg-muted-text"
                      style={{ width: `${(100 * progress.done) / Math.max(1, progress.total)}%` }}
                    />
                  </div>
                  <p>The first open reads every note. Later opens only check what changed.</p>
                </>
              )}
            </>
          ) : null}
        </div>
      </div>
    )
  }

  // All notes (the workspace database, folder '') is a single table.
  if (isAllNotes) {
    return (
      <div className="flex h-full flex-col overflow-hidden">
        <div className="flex-1 overflow-hidden">
          <DatabaseTableView databaseFolderPath={databaseFolderPath} />
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <ViewSwitcher
        views={meta.views}
        activeViewId={switchingToViewId ?? meta.activeViewId}
        onViewChange={handleViewChange}
        onCreateView={handleCreateView}
        onRenameView={handleRenameView}
        onDeleteView={handleDeleteView}
      />
      {switchError && (
        <p role="alert" className="px-4 text-sm text-maek-red">
          {switchError}
        </p>
      )}
      <div className="flex-1 overflow-hidden">
        <>
          {activeView === 'table' && (
            <DatabaseTableView
              key={activeViewDefinition?.id}
              databaseFolderPath={databaseFolderPath}
            />
          )}
          {activeView === 'kanban' && (
            <DatabaseKanbanView
              key={activeViewDefinition?.id}
              databaseFolderPath={databaseFolderPath}
            />
          )}
          {activeView === 'calendar' && (
            <DatabaseCalendarView
              key={activeViewDefinition?.id}
              databaseFolderPath={databaseFolderPath}
            />
          )}
          {activeView === 'timeline' && (
            <DatabaseTimelineView
              key={activeViewDefinition?.id}
              databaseFolderPath={databaseFolderPath}
            />
          )}
        </>
      </div>
    </div>
  )
}

// useDatabaseView - Loads meta + rows for a database folder and exposes mutations.
//
// Flow:
//   1. Resolve the DatabaseMeta by matching the folder path against workspaceStore.databases
//   2. Reuse the workspace/database snapshot; sync missing or invalidated entries
//      against stable disk fingerprints and content hashes
//   3. Expose mutation helpers that write to the markdown file first, then refresh

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DatabaseColumnSchema, DatabaseMeta, DatabaseRow } from '@shared/types'
import { useWorkspaceStore } from '../../explorer/stores/workspaceStore'
import { useLinkUpdateReporter } from '@renderer/features/editor/hooks/useLinkUpdateReporter'

interface RowSnapshot {
  freshlyEnsured?: boolean
  rows: DatabaseRow[]
  loaded: boolean
  error?: string | null
  refresh?: () => Promise<void>
  pending?: Promise<void>
  suspended: number
  invalidated: boolean
  listeners: Set<() => void>
}
const snapshots = new Map<string, RowSnapshot>()
function snapshotFor(key: string): RowSnapshot {
  let snapshot = snapshots.get(key)
  if (!snapshot) {
    snapshot = { rows: [], loaded: false, suspended: 0, invalidated: false, listeners: new Set() }
    snapshots.set(key, snapshot)
  }
  return snapshot
}

export function primeDatabaseRows(root: string, id: string, rows: DatabaseRow[]): void {
  const snapshot = snapshotFor(JSON.stringify([root, id]))
  snapshot.rows = rows
  snapshot.loaded = true
  snapshot.freshlyEnsured = true
}
let watcherInstalled = false
function ensureRowsWatcher(): void {
  if (watcherInstalled) return
  watcherInstalled = true
  window.api.onDatabaseRowsChanged((payload) => {
    const snapshot = snapshots.get(JSON.stringify([payload.workspacePath, payload.databaseId]))
    if (!snapshot) return
    if (!snapshot.listeners.size || snapshot.suspended) snapshot.invalidated = true
    else void snapshot.refresh?.()
  })
}

interface DatabaseViewState {
  meta: DatabaseMeta | null
  rows: DatabaseRow[]
  isLoading: boolean
  hasLoadedRows: boolean
  error: string | null
}

interface DatabaseViewApi extends DatabaseViewState {
  reload: () => Promise<void>
  /** Returns the newly created row on success so callers can track its id. */
  addRow: (initialValues?: Record<string, unknown>) => Promise<DatabaseRow | null>
  /** Insert a row above or below a reference row. */
  insertRow: (referenceRowId: string, position: 'above' | 'below') => Promise<DatabaseRow | null>
  deleteRow: (rowId: string) => Promise<void>
  updateCell: (rowId: string, columnName: string, value: unknown) => Promise<boolean>
  updateSchema: (schema: DatabaseColumnSchema[]) => Promise<boolean>
  /** Rename a row's file (title edit). Returns true on success. */
  renameRow: (rowId: string, newTitle: string) => Promise<boolean>
  /** Bulk-reorder rows by id (drag-and-drop). */
  reorderRows: (orderedRowIds: string[]) => Promise<void>
  /** Replace local rows with an authoritative snapshot (used after atomic drops). */
  applyAuthoritativeRows: (rows: DatabaseRow[]) => void
  /** Ignore onDatabaseRowsChanged refetches until resumeWatcher() is called. */
  suspendWatcher: () => void
  resumeWatcher: () => void
}

/** Convert an absolute folder path to the workspace-relative form stored in SQLite. */
function toRelativeFolderPath(rootPath: string, absolutePath: string): string {
  if (absolutePath === rootPath) return ''
  if (absolutePath.startsWith(`${rootPath}/`)) {
    return absolutePath.slice(rootPath.length + 1)
  }
  return absolutePath
}

/** Refresh the workspace database registry (keeps the explorer + other views in sync). */
async function refreshRegistry(rootPath: string): Promise<DatabaseMeta[]> {
  const result = await window.api.databaseGetAll(rootPath)
  if (result.success) {
    useWorkspaceStore.getState().setDatabases(result.databases)
    return result.databases
  }
  return []
}

export function useDatabaseView(databaseFolderPath: string): DatabaseViewApi {
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const registeredDatabases = useWorkspaceStore((s) => s.databases)

  // Locate the meta record matching this folder path.
  const meta = useMemo<DatabaseMeta | null>(() => {
    if (!rootPath) return null
    const relative = toRelativeFolderPath(rootPath, databaseFolderPath)
    return registeredDatabases.find((d) => d.folderPath === relative) ?? null
  }, [rootPath, databaseFolderPath, registeredDatabases])

  const key = JSON.stringify([rootPath, meta?.id])
  const snapshot = snapshotFor(key)
  const [, notify] = useState(0)
  const rows = snapshot.rows
  const setRows = useCallback(
    (next: DatabaseRow[] | ((previous: DatabaseRow[]) => DatabaseRow[])) => {
      snapshot.rows = typeof next === 'function' ? next(snapshot.rows) : next
      snapshot.loaded = true
      for (const listener of snapshot.listeners) listener()
    },
    [snapshot]
  )
  const isLoading = !snapshot.loaded || Boolean(snapshot.pending)
  const [mutationError, setError] = useState<string | null>(null)
  const error = mutationError ?? snapshot.error ?? null
  const watcherSuspendedRef = useRef(false)
  const observedMeta = useRef(meta)
  observedMeta.current = meta
  const databaseId = meta?.id
  const reload = useCallback(async () => {
    if (!rootPath || !databaseId) return
    if (snapshot.suspended) {
      snapshot.invalidated = true
      return
    }
    if (snapshot.pending) return snapshot.pending
    snapshot.error = null
    setError(null)
    snapshot.pending = (async () => {
      try {
        if (!snapshot.loaded) {
          const stored = await window.api.databaseGetRows(rootPath, databaseId)
          if (stored.success && stored.rows.length) setRows(stored.rows)
        }
        if (databaseFolderPath === rootPath) {
          const ensured = await window.api.databaseEnsureWorkspace(rootPath)
          if (!ensured.success) throw new Error(ensured.error)
          const state = useWorkspaceStore.getState()
          state.setDatabases(
            state.databases.map((db) => (db.id === databaseId ? ensured.database : db))
          )
        }
        const result =
          databaseFolderPath === rootPath
            ? await window.api.databaseGetRows(rootPath, databaseId)
            : await window.api.databaseSync(rootPath, databaseId)
        if (!result.success) throw new Error(result.error)
        if (snapshot.suspended) snapshot.invalidated = true
        else {
          snapshot.error = null
          setRows(result.rows)
        }
      } catch (err) {
        snapshot.error = err instanceof Error ? err.message : 'Failed to load database rows'
        for (const listener of snapshot.listeners) listener()
      } finally {
        snapshot.pending = undefined
        for (const listener of snapshot.listeners) listener()
      }
    })()
    for (const listener of snapshot.listeners) listener()
    return snapshot.pending
  }, [rootPath, databaseId, databaseFolderPath, snapshot, setRows])

  useEffect(() => {
    const listener = (): void => notify((value) => value + 1)
    ensureRowsWatcher()
    snapshot.refresh = reload
    snapshot.listeners.add(listener)
    if (snapshot.freshlyEnsured) snapshot.freshlyEnsured = false
    else if (!snapshot.loaded || snapshot.invalidated || databaseFolderPath === rootPath) {
      snapshot.invalidated = false
      void reload()
    }
    return () => {
      snapshot.listeners.delete(listener)
      if (!snapshot.listeners.size) snapshot.refresh = undefined
      if (watcherSuspendedRef.current) {
        watcherSuspendedRef.current = false
        snapshot.suspended = Math.max(0, snapshot.suspended - 1)
      }
    }
  }, [snapshot, reload, databaseFolderPath, rootPath])

  const reloadWithRegistry = useCallback(async () => {
    if (rootPath) await refreshRegistry(rootPath)
    await reload()
  }, [rootPath, reload])

  const addRow = useCallback(
    async (initialValues?: Record<string, unknown>): Promise<DatabaseRow | null> => {
      if (!rootPath || !meta) return null
      const result = await window.api.databaseAddRow(rootPath, meta.id, initialValues)
      if (!result.success) {
        setError(result.error)
        return null
      }
      await reload()
      return result.row
    },
    [rootPath, meta, reload]
  )

  const insertRow = useCallback(
    async (referenceRowId: string, position: 'above' | 'below'): Promise<DatabaseRow | null> => {
      if (!rootPath || !meta) return null
      const result = await window.api.databaseInsertRow(rootPath, meta.id, referenceRowId, position)
      if (!result.success) {
        setError(result.error)
        return null
      }
      await reload()
      return result.row
    },
    [rootPath, meta, reload]
  )

  const deleteRow = useCallback(
    async (rowId: string) => {
      if (!rootPath || !meta) return
      const result = await window.api.databaseDeleteRow(
        rootPath,
        meta.id,
        rowId,
        snapshot.rows.find((row) => row.id === rowId)?.fileHash,
        meta.updatedAt
      )
      if (!result.success) {
        setError(result.error)
        return
      }
      await reload()
    },
    [rootPath, meta, reload, snapshot]
  )

  const updateCell = useCallback(
    async (rowId: string, columnName: string, value: unknown): Promise<boolean> => {
      if (!rootPath || !meta) return false
      try {
        const observed = snapshot.rows.find((row) => row.id === rowId)
        const result = await window.api.databaseUpdateCell(
          rootPath,
          meta.id,
          rowId,
          columnName,
          value,
          observed?.fileHash,
          observedMeta.current?.updatedAt
        )
        if (!result.success) throw new Error(result.error)
        setRows((previous) => previous.map((row) => (row.id === result.row.id ? result.row : row)))
        setError(null)
        return true
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to save cell')
        await refreshRegistry(rootPath).catch(() => undefined)
        return false
      }
    },
    [rootPath, meta, snapshot, setRows]
  )
  const updateSchema = useCallback(
    async (schema: DatabaseColumnSchema[]): Promise<boolean> => {
      if (!rootPath || !meta) return false
      try {
        const result = await window.api.databaseUpdateSchema(
          rootPath,
          meta.id,
          schema,
          meta.updatedAt
        )
        if (!result.success) throw new Error(result.error)
        observedMeta.current = result.database
        await refreshRegistry(rootPath)
        return true
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to save schema')
        await refreshRegistry(rootPath).catch(() => undefined)
        return false
      }
    },
    [rootPath, meta]
  )

  const reportLinkUpdate = useLinkUpdateReporter()
  const renameRow = useCallback(
    async (rowId: string, newTitle: string): Promise<boolean> => {
      if (!rootPath || !meta) return false
      const result = await window.api.databaseRenameRow(
        rootPath,
        meta.id,
        rowId,
        newTitle,
        snapshot.rows.find((row) => row.id === rowId)?.fileHash,
        meta.updatedAt
      )
      if (!result.success) {
        setError(result.error)
        return false
      }
      await reload()
      await reportLinkUpdate(result.linksUpdated)
      return true
    },
    [rootPath, meta, reload, snapshot, reportLinkUpdate]
  )

  const reorderRows = useCallback(
    async (orderedRowIds: string[]): Promise<void> => {
      if (!rootPath || !meta) return
      // Optimistic local reorder to avoid flicker. Merge hidden rows back.
      setRows((prev) => {
        const byId = new Map(prev.map((r) => [r.id, r]))
        const orderedSet = new Set(orderedRowIds)
        const reordered = orderedRowIds.map((id) => byId.get(id)).filter(Boolean) as DatabaseRow[]
        const hidden = prev.filter((r) => !orderedSet.has(r.id))
        return [...reordered, ...hidden]
      })
      const result = await window.api.databaseReorderRows(rootPath, meta.id, orderedRowIds)
      if (!result.success) {
        setError(result.error)
        await reload()
      }
    },
    [rootPath, meta, reload, setRows]
  )

  const applyAuthoritativeRows = useCallback(
    (authoritative: DatabaseRow[]): void => {
      setRows(authoritative)
    },
    [setRows]
  )

  const suspendWatcher = useCallback((): void => {
    if (!watcherSuspendedRef.current) snapshot.suspended++
    watcherSuspendedRef.current = true
  }, [snapshot])

  const resumeWatcher = useCallback((): void => {
    if (watcherSuspendedRef.current) snapshot.suspended = Math.max(0, snapshot.suspended - 1)
    watcherSuspendedRef.current = false
    if (!snapshot.suspended && snapshot.invalidated) {
      snapshot.invalidated = false
      void (snapshot.pending ?? Promise.resolve()).then(() => reload())
    }
  }, [snapshot, reload])

  return {
    meta,
    rows,
    isLoading,
    hasLoadedRows: snapshot.loaded,
    error,
    reload: reloadWithRegistry,
    addRow,
    insertRow,
    deleteRow,
    updateCell,
    updateSchema,
    renameRow,
    reorderRows,
    applyAuthoritativeRows,
    suspendWatcher,
    resumeWatcher
  }
}

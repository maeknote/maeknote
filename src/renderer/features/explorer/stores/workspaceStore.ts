import { coalesceFileBatches } from '../utils/coalesceFileBatches'
// Workspace Store - Zustand store for file tree state management
// Handles workspace data and surgical updates from file watcher

import { useMemo } from 'react'
import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type { DatabaseMeta, FileNode, ScanResult, FileChangeList } from '@shared/types'
import { applyChanges, isStaleBatch } from '../utils/surgicalUpdate'
import { collectReconcileDirectories } from '../utils/treeReconcile'
import { createDeferQueue } from '../utils/deferQueue'
import { emitTreeBatchApplied } from '../utils/treeBatchEvents'
import { deriveSearchableFiles, deriveVisibleFiles } from '../utils/workspaceProjection'
import { dropUnderUnloaded, unloadedDeferredFolders } from '../utils/deferredFolders'
import { useBrowseAsFolderStore } from './browseAsFolderStore'
import { useExplorerSettingsStore } from './explorerSettingsStore'
import { isWorkspaceSettingsPath } from '../utils/workspaceSettings'

/**
 * One-entry memo for the search projection.
 *
 * Only the file pickers and wiki-link resolution ever read this list, and they
 * are closed most of the time — computing it eagerly on every file change
 * allocated a copy of the whole workspace for nobody. The memo keeps repeat
 * reads free while the inputs hold still.
 */
let searchableMemo: {
  rawFiles: FileNode[]
  rootPath: string | null
  databases: DatabaseMeta[]
  showHiddenFiles: boolean
  shownHiddenPaths: string[]
  result: FileNode[]
} | null = null

function projectionOptions(): { showHiddenFiles: boolean; shownHiddenPaths: string[] } {
  const { showHiddenFiles, shownHiddenPaths } = useExplorerSettingsStore.getState()
  return { showHiddenFiles, shownHiddenPaths }
}

function computeSearchableFiles(
  rawFiles: FileNode[],
  rootPath: string | null,
  databases: DatabaseMeta[]
): FileNode[] {
  const { showHiddenFiles, shownHiddenPaths } = projectionOptions()
  if (
    searchableMemo &&
    searchableMemo.showHiddenFiles === showHiddenFiles &&
    searchableMemo.shownHiddenPaths === shownHiddenPaths &&
    searchableMemo.rawFiles === rawFiles &&
    searchableMemo.rootPath === rootPath &&
    searchableMemo.databases === databases
  ) {
    return searchableMemo.result
  }
  const result = deriveSearchableFiles(rawFiles, rootPath, databases, {
    showHiddenFiles,
    shownHiddenPaths
  })
  searchableMemo = { rawFiles, rootPath, databases, showHiddenFiles, shownHiddenPaths, result }
  return result
}

/**
 * Search projection for callers outside React (wiki-link resolution).
 *
 * Components should use the `useSearchableFiles` hook instead so they
 * re-render when the workspace changes.
 */
export function getSearchableFilesSnapshot(): FileNode[] {
  const { rawFiles, rootPath, databases } = useWorkspaceStore.getState()
  return computeSearchableFiles(rawFiles, rootPath, databases)
}

export interface FileOpenIntent {
  fileId: string
  fileName: string
  parentName: string
  mode: 'preview' | 'pin'
  /** What kind of content this intent targets. Defaults to 'file'. */
  kind?: 'file' | 'database'
}

interface WorkspaceState {
  // Data
  rootPath: string | null
  rootName: string | null
  /** Raw flat file node array straight from the scanner (no database filtering). */
  rawFiles: FileNode[]
  /** Derived tree data: `rawFiles` with database folders marked and their children hidden. */
  files: FileNode[]
  /** List of registered database metadata for the current workspace. */
  databases: DatabaseMeta[]
  selectedFile: FileNode | null
  createContextDir: string | null
  fileOpenIntent: FileOpenIntent | null

  // Status
  isLoading: boolean
  isRestoring: boolean
  error: string | null
  lastChangeSeq: number
  /** Watcher session that produced `lastChangeSeq`. */
  lastChangeSessionId: string | null
  /**
   * Whether the workspace root folder is currently present. `missing` when the
   * watcher reported the root disappeared (moved/renamed/unmounted). The tree
   * stays visible but read-only while missing.
   */
  rootStatus: 'ok' | 'missing'
  setRootStatus: (status: 'ok' | 'missing') => void
  /**
   * `loading` while `rootPath` is known but its tree is still being scanned
   * (startup restores tabs in parallel with the scan). Tree changes that
   * arrive meanwhile are held and replayed when the tree lands.
   */
  treeStatus: 'ready' | 'loading'

  // Actions
  /**
   * Makes `rootPath` current before its tree exists, so tab restore and other
   * per-workspace work can start. `setWorkspace` with the same root completes it.
   */
  beginWorkspace: (rootPath: string, rootName: string) => void
  setWorkspace: (result: ScanResult) => void
  clearWorkspace: () => void
  setDatabases: (databases: DatabaseMeta[]) => void
  setSelectedFile: (file: FileNode | null) => void
  setCreateContextDir: (dir: string | null) => void
  setFileOpenIntent: (intent: FileOpenIntent | null) => void
  setLoading: (loading: boolean) => void
  setRestoring: (restoring: boolean) => void
  setError: (error: string | null) => void

  // Cross-feature: breadcrumb → tree focus
  focusNodeId: string | null
  setFocusNodeId: (id: string | null) => void

  // Inline edit after file/folder creation
  pendingEditNodeId: string | null
  setPendingEditNodeId: (id: string | null) => void

  /**
   * True while the user is renaming a node inline. Tree change batches are
   * deferred (queued) and replayed in order when editing ends, so external
   * changes never disturb the input (#112293).
   */
  treeEditing: boolean
  setTreeEditing: (editing: boolean) => void
  /** Set when a reconcile/rescan was wanted during editing; consumed when editing ends. */
  refreshAfterEditing: boolean

  // Re-derive visible files (e.g. after browse-as-folder toggle)
  refreshVisibleFiles: () => void

  /** Deferred folders whose contents are being read right now. */
  loadingFolders: string[]
  /**
   * Reads a folder the scan left unread (`deferred`) and adds its subtree.
   * Resolves false when there was nothing to load or it failed.
   */
  loadDeferredFolder: (folderId: string) => Promise<boolean>

  // Surgical update action
  applyFileChangeBatches: (batches: FileChangeList[]) => void
  applyFileChanges: (
    changeList: FileChangeList,
    options?: { fromRescan?: boolean; appliedBatches?: FileChangeList[] }
  ) => void

  // Manual full rescan triggered by the refresh button.
  rescanWorkspace: () => Promise<{ success: boolean; error?: string; total?: number }>

  /**
   * Compare the given folders (plus the root unless `includeRoot` is false)
   * with disk and apply the difference. A result is dropped when the tree
   * changed while it was computed; the next run picks the folders up again.
   */
  reconcileFolders: (
    folderPaths: string[],
    options?: { includeRoot?: boolean; alwaysInclude?: string[] }
  ) => Promise<void>
}

/**
 * Module-scoped scheduler for orphan-recovery rescans.
 *
 * Lives outside the store so the debounce timers and in-flight set survive
 * re-renders without leaking into Zustand state. One scheduler is shared
 * across the workspace because there is only one active workspace at a time.
 */
const RESCAN_DEBOUNCE_MS = 200
const orphanRescanTimers = new Map<string, ReturnType<typeof setTimeout>>()
const orphanRescanInFlight = new Set<string>()

/**
 * Batches deferred while the tree is being edited inline. Module-scoped so it
 * survives re-renders. Replayed in order by `setTreeEditing(false)`.
 */
const deferredBatches = createDeferQueue<FileChangeList>()

/**
 * Deferred folders opened in this workspace. A full rescan returns them
 * unread again, so they are read again right after it.
 */
const loadedDeferred = new Set<string>()

type ApplyFileChanges = (
  changeList: FileChangeList,
  options?: { fromRescan?: boolean; appliedBatches?: FileChangeList[] }
) => void

/**
 * Replays batches held while the tree loaded. They are applied as rescans:
 * the new tree is a fresh snapshot with its own watcher sequence, and
 * `applyChanges` is idempotent for changes the scan already saw.
 */
function replayHeld(held: ReturnType<typeof deferredBatches.drain>, apply: ApplyFileChanges): void {
  for (const batch of held) {
    const options = batch.options as { appliedBatches?: FileChangeList[] } | undefined
    apply(batch.list, { ...options, fromRescan: true })
  }
}

export const useWorkspaceStore = create<WorkspaceState>()(
  subscribeWithSelector((set, get) => ({
    // Initial state
    rootPath: null,
    rootName: null,
    rawFiles: [],
    files: [],
    databases: [],
    selectedFile: null,
    createContextDir: null,
    fileOpenIntent: null,
    isLoading: false,
    isRestoring: true,
    error: null,
    lastChangeSeq: 0,
    lastChangeSessionId: null,
    focusNodeId: null,
    pendingEditNodeId: null,
    treeEditing: false,
    refreshAfterEditing: false,
    rootStatus: 'ok',
    treeStatus: 'ready',
    loadingFolders: [],

    beginWorkspace: (rootPath, rootName) => {
      loadedDeferred.clear()
      deferredBatches.drain()
      for (const timer of orphanRescanTimers.values()) clearTimeout(timer)
      orphanRescanTimers.clear()
      set({
        rootStatus: 'ok',
        treeStatus: 'loading',
        treeEditing: false,
        refreshAfterEditing: false,
        pendingEditNodeId: null,
        focusNodeId: null,
        rootPath,
        rootName,
        rawFiles: [],
        files: [],
        databases: [],
        selectedFile: null,
        createContextDir: null,
        error: null,
        lastChangeSeq: 0,
        lastChangeSessionId: null,
        // The tree area shows the scan instead of the startup spinner.
        isRestoring: false
      })
    },

    setWorkspace: (result) => {
      const state = get()
      // Completing a `beginWorkspace`: keep what already loaded for this root
      // (databases, selection) and replay the tree changes held meanwhile.
      const completing = state.treeStatus === 'loading' && state.rootPath === result.rootPath
      if (!completing) loadedDeferred.clear()
      // Too many held batches were dropped: only a rescan can catch up then.
      const heldOverflowed = completing && deferredBatches.overflowed()
      const held = deferredBatches.drain()
      for (const timer of orphanRescanTimers.values()) clearTimeout(timer)
      orphanRescanTimers.clear()
      // When loading a new workspace, reset the database list until it is re-fetched.
      const databases: DatabaseMeta[] = completing ? state.databases : []
      set({
        rootStatus: 'ok',
        treeStatus: 'ready',
        treeEditing: false,
        refreshAfterEditing: false,
        pendingEditNodeId: null,
        focusNodeId: completing ? state.focusNodeId : null,
        rootPath: result.rootPath,
        rootName: result.rootName,
        rawFiles: result.files,
        files: deriveVisibleFiles(
          result.files,
          result.rootPath,
          databases,
          completing ? useBrowseAsFolderStore.getState().browsingIds : undefined,
          projectionOptions()
        ),
        databases,
        selectedFile: completing ? state.selectedFile : null,
        createContextDir: completing ? state.createContextDir : null,
        error: null,
        lastChangeSeq: 0,
        lastChangeSessionId: null
      })
      if (completing) replayHeld(held, get().applyFileChanges)
      if (heldOverflowed) void get().rescanWorkspace()
    },

    clearWorkspace: () => {
      loadedDeferred.clear()
      deferredBatches.drain()
      for (const timer of orphanRescanTimers.values()) clearTimeout(timer)
      orphanRescanTimers.clear()
      set({
        rootStatus: 'ok',
        treeStatus: 'ready',
        treeEditing: false,
        refreshAfterEditing: false,
        pendingEditNodeId: null,
        focusNodeId: null,
        rootPath: null,
        rootName: null,
        rawFiles: [],
        files: [],
        databases: [],
        selectedFile: null,
        createContextDir: null,
        error: null,
        lastChangeSeq: 0,
        lastChangeSessionId: null
      })
    },

    setDatabases: (databases) => {
      const state = get()
      const browsingIds = useBrowseAsFolderStore.getState().browsingIds
      set({
        databases,
        files: deriveVisibleFiles(
          state.rawFiles,
          state.rootPath,
          databases,
          browsingIds,
          projectionOptions()
        )
      })
    },

    setSelectedFile: (file) => {
      const { rootPath } = get()

      let createContextDir: string | null = null
      if (file) {
        const candidateDir =
          file.isDir && !isWorkspaceSettingsPath(file.id, rootPath)
            ? file.id
            : (file.parent ?? rootPath)
        createContextDir =
          candidateDir && isWorkspaceSettingsPath(candidateDir, rootPath) ? rootPath : candidateDir
      }

      set({ selectedFile: file, createContextDir })
    },

    setCreateContextDir: (dir) => set({ createContextDir: dir }),

    setFileOpenIntent: (intent) => set({ fileOpenIntent: intent }),

    setLoading: (loading) => set({ isLoading: loading }),

    setRestoring: (restoring) => set({ isRestoring: restoring }),

    setError: (error) => set({ error }),

    setFocusNodeId: (id) => set({ focusNodeId: id }),

    setPendingEditNodeId: (id) => set({ pendingEditNodeId: id }),

    setRootStatus: (status) => set({ rootStatus: status }),

    setTreeEditing: (editing) => {
      if (editing) {
        set({ treeEditing: true })
        return
      }
      // Editing ended: replay queued batches in order, then clear the flag.
      const overflowed = deferredBatches.overflowed()
      const batches = deferredBatches.drain()
      set({ treeEditing: false })
      if (overflowed) {
        // Too many changes accumulated; a single rescan is cheaper and safer
        // than replaying them all.
        void get().rescanWorkspace()
      } else {
        for (const batch of batches) {
          get().applyFileChanges(
            batch.list,
            batch.options as { fromRescan?: boolean; appliedBatches?: FileChangeList[] } | undefined
          )
        }
      }
      if (get().refreshAfterEditing) {
        set({ refreshAfterEditing: false })
        if (!overflowed) void get().rescanWorkspace()
      }
    },

    refreshVisibleFiles: () => {
      const state = get()
      const browsingIds = useBrowseAsFolderStore.getState().browsingIds
      set({
        files: deriveVisibleFiles(
          state.rawFiles,
          state.rootPath,
          state.databases,
          browsingIds,
          projectionOptions()
        )
      })
    },

    loadDeferredFolder: async (folderId) => {
      const { rootPath, rawFiles, loadingFolders } = get()
      const folder = rawFiles.find((node) => node.id === folderId)
      if (!rootPath || !folder?.deferred || loadingFolders.includes(folderId)) return false
      set({ loadingFolders: [...loadingFolders, folderId] })
      let files: FileNode[] | null = null
      try {
        const result = await window.api.scanFolder(folderId, rootPath)
        if (result.success) files = result.files
        else console.warn('[WorkspaceStore] scanFolder failed:', folderId, result.error)
      } catch (error) {
        console.warn('[WorkspaceStore] scanFolder threw:', folderId, error)
      }
      set((s) => ({ loadingFolders: s.loadingFolders.filter((id) => id !== folderId) }))
      const current = get()
      if (!files || current.rootPath !== rootPath) return false
      // A rescan may have replaced the node meanwhile; it is still unread then.
      if (!current.rawFiles.some((node) => node.id === folderId && node.deferred)) return false
      loadedDeferred.add(folderId)
      const known = new Set(current.rawFiles.map((node) => node.id))
      const added = files.filter((node) => !known.has(node.id))
      const nextRawFiles = [
        ...current.rawFiles.map((node) => {
          if (node.id !== folderId) return node
          const { deferred: _deferred, ...loaded } = node
          void _deferred
          return loaded
        }),
        ...added
      ]
      set({
        rawFiles: nextRawFiles,
        files: deriveVisibleFiles(
          nextRawFiles,
          rootPath,
          current.databases,
          useBrowseAsFolderStore.getState().browsingIds,
          projectionOptions()
        )
      })
      emitTreeBatchApplied({
        changeList: {
          rootPath,
          seq: 0,
          origin: 'rescan',
          changes: added.map((node) => ({ op: 'add' as const, node, isDir: node.isDir }))
        }
      })
      return true
    },

    applyFileChangeBatches: (batches) => {
      const state = get()
      if (state.treeEditing) {
        for (const batch of batches) state.applyFileChanges(batch)
        return
      }
      const merged = coalesceFileBatches(batches, state.rootPath, {
        seq: state.lastChangeSeq,
        sessionId: state.lastChangeSessionId
      })
      if (merged) state.applyFileChanges(merged.combined, { appliedBatches: merged.applied })
    },

    applyFileChanges: (changeList, options) => {
      const state = get()
      const fromRescan = options?.fromRescan === true

      // Validate workspace match
      if (changeList.rootPath !== state.rootPath) {
        console.warn('[WorkspaceStore] Ignoring changes for different workspace')
        return
      }

      // While the tree is still being scanned there is nothing to patch; hold
      // every batch (rescans included) and replay it once the tree lands.
      if (state.treeStatus === 'loading') {
        deferredBatches.push({ list: changeList, options })
        return
      }

      // Nothing inside an unread deferred folder is in the tree yet; a change
      // there would show a partial folder. Opening the folder reads it whole.
      changeList = dropUnderUnloaded(changeList, unloadedDeferredFolders(state.rawFiles))

      // While the user renames inline, hold incoming batches and replay them in
      // order when editing ends. Rescan-originated batches are the replay/resync
      // path itself, so they are never deferred.
      if (state.treeEditing && !fromRescan) {
        deferredBatches.push({ list: changeList, options })
        return
      }

      // While the root is missing, a batch that is only deletes is the root
      // loss echoing through; don't empty the tree. Adds (the root returning)
      // and rescans still apply.
      if (
        state.rootStatus === 'missing' &&
        !fromRescan &&
        changeList.changes.length > 0 &&
        changeList.changes.every((c) => c.op === 'delete')
      ) {
        return
      }

      // Rescan batches are idempotent snapshots outside the watcher sequence.
      // Letting their seq into the cursor used to drop every later watcher
      // batch as stale, freezing the tree until the workspace was reopened.
      const cursor = { seq: state.lastChangeSeq, sessionId: state.lastChangeSessionId }
      if (!fromRescan && isStaleBatch(changeList, cursor)) {
        console.warn('[WorkspaceStore] Ignoring stale change batch:', changeList.seq)
        return
      }
      const nextCursor = fromRescan
        ? {}
        : {
            lastChangeSeq: changeList.seq,
            lastChangeSessionId: changeList.sessionId ?? state.lastChangeSessionId
          }

      // Apply surgical updates to the raw (unfiltered) file list.
      const { files: nextRawFiles, orphanParents } = applyChanges(state.rawFiles, changeList)

      if (nextRawFiles === state.rawFiles) {
        set(nextCursor)
        for (const batch of options?.appliedBatches ?? [changeList])
          emitTreeBatchApplied({ changeList: batch })
        return
      }

      // Re-derive the visible file list after the raw data changes.
      const browsingIds = useBrowseAsFolderStore.getState().browsingIds
      const nextFiles = deriveVisibleFiles(
        nextRawFiles,
        state.rootPath,
        state.databases,
        browsingIds,
        projectionOptions()
      )
      // Check if selected file was deleted from the visible tree.
      let newSelectedFile = state.selectedFile
      if (state.selectedFile && !nextFiles.some((f) => f.id === state.selectedFile?.id)) {
        newSelectedFile = null
      }

      let createContextDir = state.createContextDir
      if (
        createContextDir &&
        createContextDir !== state.rootPath &&
        !nextFiles.some((f) => f.id === createContextDir && f.isDir)
      ) {
        createContextDir = null
      }

      set({
        rawFiles: nextRawFiles,
        files: nextFiles,
        selectedFile: newSelectedFile,
        createContextDir,
        ...nextCursor
      })

      for (const batch of options?.appliedBatches ?? [changeList])
        emitTreeBatchApplied({ changeList: batch })

      // Orphan recovery: when chokidar drops `addDir`, the child node lands
      // in `rawFiles` but `buildTree` cannot place it. Ask main to rescan
      // each missing parent — `applyChanges` is idempotent so the eventual
      // batch only fills the gap. Do not recurse from rescan-originated
      // batches to avoid infinite loops if the parent path is genuinely
      // unreadable.
      if (!fromRescan && orphanParents.length > 0 && state.rootPath) {
        console.warn('[WorkspaceStore] orphan parents detected, scheduling rescan:', orphanParents)
        const rootPath = state.rootPath
        for (const parent of orphanParents) {
          if (orphanRescanInFlight.has(parent)) continue
          const existing = orphanRescanTimers.get(parent)
          if (existing) clearTimeout(existing)
          const timer = setTimeout(() => {
            orphanRescanTimers.delete(parent)
            orphanRescanInFlight.add(parent)
            void window.api
              .rescanDirectory(parent, rootPath)
              .then((res) => {
                if (res.success) {
                  get().applyFileChanges(res.changes, { fromRescan: true })
                } else {
                  console.warn('[WorkspaceStore] rescanDirectory failed:', parent, res.error)
                }
              })
              .catch((err) => {
                console.warn('[WorkspaceStore] rescanDirectory threw:', parent, err)
              })
              .finally(() => {
                orphanRescanInFlight.delete(parent)
              })
          }, RESCAN_DEBOUNCE_MS)
          orphanRescanTimers.set(parent, timer)
        }
      }
    },

    rescanWorkspace: async () => {
      const state = get()
      if (state.treeEditing) {
        set({ refreshAfterEditing: true })
        return { success: true }
      }
      if (!state.rootPath || state.rootStatus === 'missing') {
        return { success: false, error: 'No active workspace' }
      }
      try {
        const res = await window.api.rescanWorkspace()
        if (!res.success) {
          return { success: false, error: res.error }
        }
        const { rootPath, rootName, files } = res.data
        // Workspace may have been switched while the scan was in flight.
        if (rootPath !== get().rootPath) {
          return { success: false, error: 'Workspace changed during rescan' }
        }
        if (get().rootStatus === 'missing')
          return { success: false, error: 'Workspace folder not found' }
        if (get().treeEditing) {
          set({ refreshAfterEditing: true })
          return { success: true }
        }
        // A tree still loading takes the rescan as its first full tree.
        if (get().treeStatus === 'loading') {
          get().setWorkspace({ rootPath, rootName, files })
          return { success: true, total: files.length }
        }
        // A watcher batch or an app operation may be newer than the snapshot.
        // Retry after quiet instead of overwriting those newer tree changes.
        if (get().rawFiles !== state.rawFiles) {
          setTimeout(() => {
            if (get().rootPath === rootPath) void get().rescanWorkspace()
          }, 200)
          return { success: true }
        }
        const databases = get().databases
        const browsingIds = useBrowseAsFolderStore.getState().browsingIds
        const nextFiles = deriveVisibleFiles(
          files,
          rootPath,
          databases,
          browsingIds,
          projectionOptions()
        )
        set({
          rootPath,
          rootName,
          rawFiles: files,
          files: nextFiles
        })
        for (const id of loadedDeferred)
          if (files.some((file) => file.id === id && file.deferred))
            void get().loadDeferredFolder(id)
        const ids = new Set(files.map((file) => file.id))
        emitTreeBatchApplied({
          changeList: {
            rootPath,
            seq: 0,
            origin: 'rescan',
            changes: [
              ...state.rawFiles
                .filter((file) => !ids.has(file.id))
                .map((file) => ({ op: 'delete' as const, path: file.id, isDir: file.isDir })),
              ...files.map((node) => ({ op: 'add' as const, node, isDir: node.isDir }))
            ]
          }
        })
        return { success: true, total: files.length }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error'
        console.error('[WorkspaceStore] rescanWorkspace error:', error)
        return { success: false, error: message }
      }
    },

    reconcileFolders: async (folderPaths, options) => {
      const { rootPath, rawFiles, treeStatus } = get()
      // Nothing to compare against until the first full tree is in.
      if (!rootPath || treeStatus === 'loading') return
      const unloaded = unloadedDeferredFolders(rawFiles)
      const directories = collectReconcileDirectories(
        rawFiles,
        rootPath,
        folderPaths,
        options
      ).filter((directory) => !unloaded.has(directory.path))
      if (directories.length === 0) return
      try {
        const res = await window.api.reconcileDirectories({ rootPath, directories })
        if (!res.success) {
          console.warn('[WorkspaceStore] reconcileDirectories failed:', res.error)
          return
        }
        // Any batch applied meanwhile may be newer than the disk read; applying
        // this diff on top could resurrect a just-deleted node.
        const current = get()
        if (current.rootPath !== rootPath || current.rawFiles !== rawFiles) return
        if (res.changes.changes.length === 0) return
        console.info('[WorkspaceStore] reconcile fixed tree drift:', res.changes.changes.length)
        current.applyFileChanges(res.changes, { fromRescan: true })
      } catch (error) {
        console.warn('[WorkspaceStore] reconcileDirectories threw:', error)
      }
    }
  }))
)

// Selector hooks for optimized re-renders
export const useFiles = (): FileNode[] => useWorkspaceStore((s) => s.files)
export const useSearchableFiles = (): FileNode[] => {
  const rawFiles = useWorkspaceStore((s) => s.rawFiles)
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const databases = useWorkspaceStore((s) => s.databases)
  // Subscribed so the memo recomputes when the hidden-files settings change.
  const showHiddenFiles = useExplorerSettingsStore((s) => s.showHiddenFiles)
  const shownHiddenPaths = useExplorerSettingsStore((s) => s.shownHiddenPaths)
  return useMemo(
    () => computeSearchableFiles(rawFiles, rootPath, databases),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read inside via projectionOptions()
    [rawFiles, rootPath, databases, showHiddenFiles, shownHiddenPaths]
  )
}
export const useRootPath = (): string | null => useWorkspaceStore((s) => s.rootPath)
export const useRootName = (): string | null => useWorkspaceStore((s) => s.rootName)
export const useRootStatus = (): 'ok' | 'missing' => useWorkspaceStore((s) => s.rootStatus)
/** False while the workspace tree is still being scanned. */
export const useTreeReady = (): boolean => useWorkspaceStore((s) => s.treeStatus === 'ready')
export const useSelectedFile = (): FileNode | null => useWorkspaceStore((s) => s.selectedFile)
export const useWorkspaceLoading = (): boolean => useWorkspaceStore((s) => s.isLoading)
export const useWorkspaceRestoring = (): boolean => useWorkspaceStore((s) => s.isRestoring)
export const useWorkspaceError = (): string | null => useWorkspaceStore((s) => s.error)
export const useCreateContextDir = (): string | null => useWorkspaceStore((s) => s.createContextDir)
export const usePendingEditNodeId = (): string | null =>
  useWorkspaceStore((s) => s.pendingEditNodeId)

// When the hidden-files preference changes: re-derive at once (hiding is
// instant), then rescan so the raw list matches main's scan policy (showing
// needs dot entries that the hidden scan never read).
useExplorerSettingsStore.subscribe((state, previous) => {
  if (
    state.showHiddenFiles === previous.showHiddenFiles &&
    state.shownHiddenPaths === previous.shownHiddenPaths &&
    state.excludePatterns === previous.excludePatterns &&
    state.respectGitignore === previous.respectGitignore &&
    state.watchMode === previous.watchMode &&
    state.deferredFolders === previous.deferredFolders
  )
    return
  const workspace = useWorkspaceStore.getState()
  if (!workspace.rootPath || state.rootPath !== workspace.rootPath) return
  workspace.refreshVisibleFiles()
  const isToggle = previous.loaded && state.loaded && previous.rootPath === state.rootPath
  if (isToggle) void workspace.rescanWorkspace()
})

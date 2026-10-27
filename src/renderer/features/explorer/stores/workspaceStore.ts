// Workspace Store - Zustand store for file tree state management
// Handles workspace data and surgical updates from file watcher

import { useMemo } from 'react'
import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type { DatabaseMeta, FileNode, ScanResult, FileChangeList } from '@shared/types'
import { applyChanges } from '../utils/surgicalUpdate'
import { deriveSearchableFiles, deriveVisibleFiles } from '../utils/workspaceProjection'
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

  // Actions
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

  // Re-derive visible files (e.g. after browse-as-folder toggle)
  refreshVisibleFiles: () => void

  // Surgical update action
  applyFileChanges: (changeList: FileChangeList, options?: { fromRescan?: boolean }) => void

  // Manual full rescan triggered by the refresh button.
  rescanWorkspace: () => Promise<{ success: boolean; error?: string; total?: number }>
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
    focusNodeId: null,
    pendingEditNodeId: null,

    setWorkspace: (result) => {
      // When loading a new workspace, reset the database list until it is re-fetched.
      const databases: DatabaseMeta[] = []
      set({
        rootPath: result.rootPath,
        rootName: result.rootName,
        rawFiles: result.files,
        files: deriveVisibleFiles(
          result.files,
          result.rootPath,
          databases,
          undefined,
          projectionOptions()
        ),
        databases,
        selectedFile: null,
        createContextDir: null,
        error: null,
        lastChangeSeq: 0
      })
    },

    clearWorkspace: () =>
      set({
        rootPath: null,
        rootName: null,
        rawFiles: [],
        files: [],
        databases: [],
        selectedFile: null,
        createContextDir: null,
        error: null,
        lastChangeSeq: 0
      }),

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

    applyFileChanges: (changeList, options) => {
      const state = get()

      // Validate sequence (ignore stale/duplicate batches)
      if (changeList.seq <= state.lastChangeSeq) {
        console.warn('[WorkspaceStore] Ignoring stale change batch:', changeList.seq)
        return
      }

      // Validate workspace match
      if (changeList.rootPath !== state.rootPath) {
        console.warn('[WorkspaceStore] Ignoring changes for different workspace')
        return
      }

      // Apply surgical updates to the raw (unfiltered) file list.
      const { files: nextRawFiles, orphanParents } = applyChanges(state.rawFiles, changeList)

      if (nextRawFiles === state.rawFiles) {
        set({ lastChangeSeq: changeList.seq })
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
        lastChangeSeq: changeList.seq
      })

      // Orphan recovery: when chokidar drops `addDir`, the child node lands
      // in `rawFiles` but `buildTree` cannot place it. Ask main to rescan
      // each missing parent — `applyChanges` is idempotent so the eventual
      // batch only fills the gap. Do not recurse from rescan-originated
      // batches to avoid infinite loops if the parent path is genuinely
      // unreadable.
      if (!options?.fromRescan && orphanParents.length > 0 && state.rootPath) {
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
      if (!state.rootPath) {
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
        return { success: true, total: files.length }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error'
        console.error('[WorkspaceStore] rescanWorkspace error:', error)
        return { success: false, error: message }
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
    state.shownHiddenPaths === previous.shownHiddenPaths
  )
    return
  const workspace = useWorkspaceStore.getState()
  if (!workspace.rootPath || state.rootPath !== workspace.rootPath) return
  workspace.refreshVisibleFiles()
  const isToggle = previous.loaded && state.loaded && previous.rootPath === state.rootPath
  if (isToggle) void workspace.rescanWorkspace()
})

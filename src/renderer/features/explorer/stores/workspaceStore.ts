// Workspace Store - Zustand store for file tree state management
// Handles workspace data and surgical updates from file watcher

import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type { DatabaseMeta, FileNode, ScanResult, FileChangeList } from '@shared/types'
import { applyChanges } from '../utils/surgicalUpdate'
import { useBrowseAsFolderStore } from './browseAsFolderStore'
import {
  getWorkspaceSettingsDefinitionByDirName,
  getWorkspaceSettingsRootPath,
  isWorkspaceSettingsPath
} from '../utils/workspaceSettings'

/** Build the set of absolute paths for each registered database folder. */
function databaseAbsolutePaths(rootPath: string, databases: DatabaseMeta[]): Set<string> {
  const set = new Set<string>()
  for (const db of databases) {
    const normalized = db.folderPath.split('/').filter(Boolean).join('/')
    set.add(normalized ? `${rootPath}/${normalized}` : rootPath)
  }
  return set
}

function meetingAbsolutePaths(rawFiles: FileNode[]): Set<string> {
  const set = new Set<string>()
  for (const node of rawFiles) {
    if (node.isDir && node.isMeeting) {
      set.add(node.id)
    }
  }
  return set
}

// Tree display order: workspace settings → regular folders → note-like folders → files.
function nodeTier(n: FileNode): 0 | 1 | 2 | 3 {
  if (n.isWorkspaceSettings) return 0
  if (!n.isDir) return 3
  return n.isDatabase || n.isMeeting ? 2 : 1
}

function compareTreeNodes(a: FileNode, b: FileNode): number {
  const ta = nodeTier(a)
  const tb = nodeTier(b)
  if (ta !== tb) return ta - tb
  if (a.isWorkspaceSettings && b.isWorkspaceSettings) {
    const aOrder = getWorkspaceSettingsDefinitionByDirName(a.name)?.order ?? Number.MAX_SAFE_INTEGER
    const bOrder = getWorkspaceSettingsDefinitionByDirName(b.name)?.order ?? Number.MAX_SAFE_INTEGER
    if (aOrder !== bOrder) return aOrder - bOrder
  }
  return a.name.toLowerCase().localeCompare(b.name.toLowerCase())
}

/**
 * Search-facing projection of the raw file list.
 *   - Includes every node (note-like folder children are NOT filtered out).
 *   - Database and meeting folder nodes are tagged so pickers can render the
 *     correct icon and route them through the right open intent.
 *   - Browse-as-folder state is intentionally ignored: search always sees all files.
 */
function deriveSearchableFiles(
  rawFiles: FileNode[],
  rootPath: string | null,
  databases: DatabaseMeta[]
): FileNode[] {
  const dbAbsolutePaths = rootPath ? databaseAbsolutePaths(rootPath, databases) : new Set<string>()
  const meetingPaths = meetingAbsolutePaths(rawFiles)
  const result = rawFiles
    .filter((node) => !isWorkspaceSettingsPath(node.id, rootPath))
    .map((node) => ({
      ...node,
      isDatabase: dbAbsolutePaths.has(node.id),
      isMeeting: meetingPaths.has(node.id)
    }))
  result.sort(compareTreeNodes)
  return result
}

/**
 * Given raw scanner output + the list of registered databases,
 * produce the FileNode array that should be shown in the tree:
 *   - Folders whose paths match note-like folders get tagged.
 *   - Descendants of any collapsed note-like folder are filtered out.
 */
function deriveVisibleFiles(
  rawFiles: FileNode[],
  rootPath: string | null,
  databases: DatabaseMeta[],
  browsingAsFolder: Set<string> = new Set()
): FileNode[] {
  const dbAbsolutePaths = rootPath ? databaseAbsolutePaths(rootPath, databases) : new Set<string>()
  const meetingPaths = meetingAbsolutePaths(rawFiles)

  // Determine which nodes should be hidden because an ancestor is a note-like folder.
  const result: FileNode[] = []
  for (const node of rawFiles) {
    if (!rootPath) continue

    const settingsPath = isWorkspaceSettingsPath(node.id, rootPath)
    const isWorkspaceSettingsRoot = node.isWorkspaceSettings === true
    if (settingsPath && !isWorkspaceSettingsRoot) {
      const settingsRootId = getWorkspaceSettingsRootPath(node.id, rootPath)
      if (!settingsRootId || !browsingAsFolder.has(settingsRootId)) continue
    }

    let isInsideCollapsedFolder = false
    for (const dbPath of dbAbsolutePaths) {
      if (node.id === dbPath) break // database folder itself stays visible
      if (node.id.startsWith(`${dbPath}/`) && !browsingAsFolder.has(dbPath)) {
        isInsideCollapsedFolder = true
        break
      }
    }
    if (!isInsideCollapsedFolder) {
      for (const meetingPath of meetingPaths) {
        if (node.id === meetingPath) break // meeting folder itself stays visible
        if (node.id.startsWith(`${meetingPath}/`) && !browsingAsFolder.has(meetingPath)) {
          isInsideCollapsedFolder = true
          break
        }
      }
    }
    if (isInsideCollapsedFolder) continue

    if (isWorkspaceSettingsRoot) {
      result.push({ ...node, browseAsFolder: browsingAsFolder.has(node.id) })
    } else if (dbAbsolutePaths.has(node.id) || meetingPaths.has(node.id)) {
      result.push({
        ...node,
        isDatabase: dbAbsolutePaths.has(node.id),
        isMeeting: meetingPaths.has(node.id),
        browseAsFolder: browsingAsFolder.has(node.id)
      })
    } else if (node.isDatabase || node.isMeeting) {
      // Node was previously marked but no longer in the note-like list — clear the flag.
      result.push({ ...node, isDatabase: false, isMeeting: false })
    } else {
      result.push(node)
    }
  }
  result.sort(compareTreeNodes)
  return result
}

export interface FileOpenIntent {
  fileId: string
  fileName: string
  parentName: string
  mode: 'preview' | 'pin'
  /** What kind of content this intent targets. Defaults to 'file'. */
  kind?: 'file' | 'database' | 'meeting' | 'workspace-settings'
}

interface WorkspaceState {
  // Data
  rootPath: string | null
  rootName: string | null
  /** Raw flat file node array straight from the scanner (no database filtering). */
  rawFiles: FileNode[]
  /** Derived tree data: `rawFiles` with database folders marked and their children hidden. */
  files: FileNode[]
  /**
   * Search-facing file list: every node including database folder descendants,
   * with database folders tagged `isDatabase = true`. Used by FilePicker/NotePicker.
   */
  searchableFiles: FileNode[]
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
    searchableFiles: [],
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
        files: deriveVisibleFiles(result.files, result.rootPath, databases),
        searchableFiles: deriveSearchableFiles(result.files, result.rootPath, databases),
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
        searchableFiles: [],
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
        files: deriveVisibleFiles(state.rawFiles, state.rootPath, databases, browsingIds),
        searchableFiles: deriveSearchableFiles(state.rawFiles, state.rootPath, databases)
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
        files: deriveVisibleFiles(state.rawFiles, state.rootPath, state.databases, browsingIds)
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

      // Re-derive the visible file list after the raw data changes.
      const browsingIds = useBrowseAsFolderStore.getState().browsingIds
      const nextFiles = deriveVisibleFiles(
        nextRawFiles,
        state.rootPath,
        state.databases,
        browsingIds
      )
      const nextSearchableFiles = deriveSearchableFiles(
        nextRawFiles,
        state.rootPath,
        state.databases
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
        searchableFiles: nextSearchableFiles,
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
        const nextFiles = deriveVisibleFiles(files, rootPath, databases, browsingIds)
        const nextSearchableFiles = deriveSearchableFiles(files, rootPath, databases)
        set({
          rootPath,
          rootName,
          rawFiles: files,
          files: nextFiles,
          searchableFiles: nextSearchableFiles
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
export const useSearchableFiles = (): FileNode[] => useWorkspaceStore((s) => s.searchableFiles)
export const useRootPath = (): string | null => useWorkspaceStore((s) => s.rootPath)
export const useRootName = (): string | null => useWorkspaceStore((s) => s.rootName)
export const useSelectedFile = (): FileNode | null => useWorkspaceStore((s) => s.selectedFile)
export const useWorkspaceLoading = (): boolean => useWorkspaceStore((s) => s.isLoading)
export const useWorkspaceRestoring = (): boolean => useWorkspaceStore((s) => s.isRestoring)
export const useWorkspaceError = (): string | null => useWorkspaceStore((s) => s.error)
export const useCreateContextDir = (): string | null => useWorkspaceStore((s) => s.createContextDir)
export const usePendingEditNodeId = (): string | null =>
  useWorkspaceStore((s) => s.pendingEditNodeId)

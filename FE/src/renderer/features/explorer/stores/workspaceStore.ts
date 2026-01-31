// Workspace Store - Zustand store for file tree state management
// Handles workspace data and surgical updates from file watcher

import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type { FileNode, ScanResult, FileChangeList } from '@shared/types'
import { applyChanges } from '../utils/surgicalUpdate'

interface WorkspaceState {
  // Data
  rootPath: string | null
  rootName: string | null
  files: FileNode[]
  selectedFile: FileNode | null

  // Status
  isLoading: boolean
  isRestoring: boolean
  error: string | null
  lastChangeSeq: number

  // Actions
  setWorkspace: (result: ScanResult) => void
  clearWorkspace: () => void
  setSelectedFile: (file: FileNode | null) => void
  setLoading: (loading: boolean) => void
  setRestoring: (restoring: boolean) => void
  setError: (error: string | null) => void

  // Surgical update action
  applyFileChanges: (changeList: FileChangeList) => void
}

export const useWorkspaceStore = create<WorkspaceState>()(
  subscribeWithSelector((set, get) => ({
    // Initial state
    rootPath: null,
    rootName: null,
    files: [],
    selectedFile: null,
    isLoading: false,
    isRestoring: true,
    error: null,
    lastChangeSeq: 0,

    setWorkspace: (result) =>
      set({
        rootPath: result.rootPath,
        rootName: result.rootName,
        files: result.files,
        selectedFile: null,
        error: null,
        lastChangeSeq: 0,
      }),

    clearWorkspace: () =>
      set({
        rootPath: null,
        rootName: null,
        files: [],
        selectedFile: null,
        error: null,
        lastChangeSeq: 0,
      }),

    setSelectedFile: (file) => set({ selectedFile: file }),

    setLoading: (loading) => set({ isLoading: loading }),

    setRestoring: (restoring) => set({ isRestoring: restoring }),

    setError: (error) => set({ error }),

    applyFileChanges: (changeList) => {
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

      // Apply surgical updates
      const { files, added, deleted } = applyChanges(state.files, changeList)

      console.log(`[WorkspaceStore] Applied changes: +${added} -${deleted}`)

      // Check if selected file was deleted
      let newSelectedFile = state.selectedFile
      if (state.selectedFile && !files.some((f) => f.id === state.selectedFile?.id)) {
        newSelectedFile = null
      }

      set({
        files,
        selectedFile: newSelectedFile,
        lastChangeSeq: changeList.seq,
      })
    },
  }))
)

// Selector hooks for optimized re-renders
export const useFiles = (): FileNode[] => useWorkspaceStore((s) => s.files)
export const useRootPath = (): string | null => useWorkspaceStore((s) => s.rootPath)
export const useRootName = (): string | null => useWorkspaceStore((s) => s.rootName)
export const useSelectedFile = (): FileNode | null => useWorkspaceStore((s) => s.selectedFile)
export const useWorkspaceLoading = (): boolean => useWorkspaceStore((s) => s.isLoading)
export const useWorkspaceRestoring = (): boolean => useWorkspaceStore((s) => s.isRestoring)
export const useWorkspaceError = (): string | null => useWorkspaceStore((s) => s.error)

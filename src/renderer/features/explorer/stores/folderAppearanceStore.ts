import { create } from 'zustand'
import type { FolderAppearance, FolderAppearanceData } from '@shared/types'
import {
  FOLDER_APPEARANCE_VERSION,
  normalizeFolderAppearance,
  toWorkspaceRelativeFolderPath
} from '../utils/folderAppearance'

interface FolderAppearanceState {
  workspacePath: string | null
  folders: Record<string, FolderAppearance>
  isLoaded: boolean
  load: (workspacePath: string) => Promise<void>
  clear: () => void
  getAppearance: (folderPath: string) => FolderAppearance | null
  setAppearance: (folderPath: string, appearance: FolderAppearance) => Promise<boolean>
  resetAppearance: (folderPath: string) => Promise<boolean>
  rebasePath: (oldPath: string, newPath: string) => Promise<void>
  removePath: (folderPath: string) => Promise<void>
}

function createData(folders: Record<string, FolderAppearance>): FolderAppearanceData {
  return {
    version: FOLDER_APPEARANCE_VERSION,
    folders
  }
}

async function persist(
  workspacePath: string | null,
  folders: Record<string, FolderAppearance>
): Promise<boolean> {
  if (!workspacePath) return false
  const result = await window.api.saveFolderAppearance(workspacePath, createData(folders))
  return result.success
}

export const useFolderAppearanceStore = create<FolderAppearanceState>()((set, get) => ({
  workspacePath: null,
  folders: {},
  isLoaded: false,

  load: async (workspacePath) => {
    const result = await window.api.loadFolderAppearance(workspacePath)
    if (!result.success) {
      set({ workspacePath, folders: {}, isLoaded: true })
      return
    }

    const folders: Record<string, FolderAppearance> = {}
    for (const [path, appearance] of Object.entries(result.data.folders)) {
      const normalized = normalizeFolderAppearance(appearance)
      if (normalized) folders[path] = normalized
    }

    set({ workspacePath, folders, isLoaded: true })
  },

  clear: () => set({ workspacePath: null, folders: {}, isLoaded: false }),

  getAppearance: (folderPath) => {
    const { workspacePath, folders } = get()
    if (!workspacePath) return null
    const relativePath = toWorkspaceRelativeFolderPath(workspacePath, folderPath)
    if (relativePath === null) return null
    return folders[relativePath] ?? null
  },

  setAppearance: async (folderPath, appearance) => {
    const { workspacePath, folders } = get()
    if (!workspacePath) return false
    const relativePath = toWorkspaceRelativeFolderPath(workspacePath, folderPath)
    if (relativePath === null) return false

    const next = { ...folders, [relativePath]: appearance }
    set({ folders: next })
    const ok = await persist(workspacePath, next)
    if (!ok) set({ folders })
    return ok
  },

  resetAppearance: async (folderPath) => {
    const { workspacePath, folders } = get()
    if (!workspacePath) return false
    const relativePath = toWorkspaceRelativeFolderPath(workspacePath, folderPath)
    if (relativePath === null) return false

    const next = { ...folders }
    delete next[relativePath]
    set({ folders: next })
    const ok = await persist(workspacePath, next)
    if (!ok) set({ folders })
    return ok
  },

  rebasePath: async (oldPath, newPath) => {
    const { workspacePath, folders } = get()
    if (!workspacePath) return
    const oldRel = toWorkspaceRelativeFolderPath(workspacePath, oldPath)
    const newRel = toWorkspaceRelativeFolderPath(workspacePath, newPath)
    if (oldRel === null || newRel === null || oldRel === newRel) return

    let changed = false
    const next: Record<string, FolderAppearance> = {}
    for (const [path, appearance] of Object.entries(folders)) {
      if (path === oldRel || path.startsWith(`${oldRel}/`)) {
        const suffix = path.slice(oldRel.length)
        next[`${newRel}${suffix}`] = appearance
        changed = true
      } else {
        next[path] = appearance
      }
    }

    if (!changed) return
    set({ folders: next })
    const ok = await persist(workspacePath, next)
    if (!ok) set({ folders })
  },

  removePath: async (folderPath) => {
    const { workspacePath, folders } = get()
    if (!workspacePath) return
    const relativePath = toWorkspaceRelativeFolderPath(workspacePath, folderPath)
    if (relativePath === null) return

    let changed = false
    const next: Record<string, FolderAppearance> = {}
    for (const [path, appearance] of Object.entries(folders)) {
      if (path === relativePath || path.startsWith(`${relativePath}/`)) {
        changed = true
      } else {
        next[path] = appearance
      }
    }

    if (!changed) return
    set({ folders: next })
    const ok = await persist(workspacePath, next)
    if (!ok) set({ folders })
  }
}))

import { create } from 'zustand'

interface WatchScopeState {
  expandedFolderPaths: string[]
  onToggle: (path: string) => void
  setExpandedFolderPaths: (paths: string[]) => void
  clear: () => void
}

export const useWatchScopeStore = create<WatchScopeState>((set, get) => ({
  expandedFolderPaths: [],
  onToggle: (path) => {
    const current = new Set(get().expandedFolderPaths)
    if (current.has(path)) {
      current.delete(path)
    } else {
      current.add(path)
    }
    set({ expandedFolderPaths: Array.from(current) })
  },
  setExpandedFolderPaths: (paths) => set({ expandedFolderPaths: Array.from(new Set(paths)) }),
  clear: () => set({ expandedFolderPaths: [] })
}))

// Browse-as-Folder Store - Tracks which database folders are expanded as regular folders

import { create } from 'zustand'

interface BrowseAsFolderState {
  /** Set of database node IDs (absolute paths) currently in browse-as-folder mode */
  browsingIds: Set<string>

  toggle: (nodeId: string) => void
  isBrowsing: (nodeId: string) => boolean
  clear: () => void
}

export const useBrowseAsFolderStore = create<BrowseAsFolderState>()((set, get) => ({
  browsingIds: new Set<string>(),

  toggle: (nodeId) =>
    set((state) => {
      const next = new Set(state.browsingIds)
      if (next.has(nodeId)) {
        next.delete(nodeId)
      } else {
        next.add(nodeId)
      }
      return { browsingIds: next }
    }),

  isBrowsing: (nodeId) => get().browsingIds.has(nodeId),

  clear: () => set({ browsingIds: new Set<string>() })
}))

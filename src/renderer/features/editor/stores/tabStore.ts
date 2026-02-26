import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type { TabItem } from '../types'
import type { PersistedTab } from '@shared/types'

interface TabState {
  tabs: TabItem[]
  activeTabId: string | null

  // Actions
  openTab: (
    id: string,
    name: string,
    parentName: string,
    content: string,
    isPreview: boolean
  ) => void
  closeTab: (id: string) => void
  closeTabs: (ids: string[]) => void
  setActiveTab: (id: string) => void
  pinTab: (id: string) => void
  updateContent: (id: string, content: string) => void
  markSaved: (id: string, content: string) => void
  reloadContent: (id: string, content: string) => void
  renameTab: (oldId: string, newId: string, newName: string) => void
  rebasePaths: (oldPrefix: string, newPrefix: string) => void
  updateScrollPosition: (id: string, scrollTop: number) => void
  reorderTabs: (fromIndex: number, toIndex: number) => void
  closeAllTabs: () => void
  getTabsUnderPath: (pathPrefix: string) => TabItem[]
  getSessionSnapshot: () => { activeTabId: string | null; tabs: PersistedTab[] }
}

export const useTabStore = create<TabState>()(
  subscribeWithSelector((set, get) => ({
    tabs: [],
    activeTabId: null,

    openTab: (id, name, parentName, content, isPreview) => {
      const state = get()

      // Already open → activate (and pin if requested as non-preview)
      const existingIndex = state.tabs.findIndex((t) => t.id === id)
      if (existingIndex !== -1) {
        if (!isPreview && state.tabs[existingIndex].isPreview) {
          // Pin the existing preview tab
          set({
            tabs: state.tabs.map((t) => (t.id === id ? { ...t, isPreview: false } : t)),
            activeTabId: id,
          })
        } else {
          set({ activeTabId: id })
        }
        return
      }

      const newTab: TabItem = {
        id,
        name,
        parentName,
        content,
        savedContent: content,
        isPreview,
        scrollTop: 0,
      }

      // If opening as preview and a preview tab already exists → replace it in-place
      if (isPreview) {
        const previewIndex = state.tabs.findIndex((t) => t.isPreview)
        if (previewIndex !== -1) {
          const newTabs = [...state.tabs]
          newTabs[previewIndex] = newTab
          set({ tabs: newTabs, activeTabId: id })
          return
        }
      }

      // Otherwise, add new tab at the end
      set({
        tabs: [...state.tabs, newTab],
        activeTabId: id,
      })
    },

    closeTab: (id) => {
      const state = get()
      const index = state.tabs.findIndex((t) => t.id === id)
      if (index === -1) return

      const newTabs = state.tabs.filter((t) => t.id !== id)

      // Determine next active tab
      let nextActiveId: string | null = null
      if (state.activeTabId === id && newTabs.length > 0) {
        // Prefer right neighbor, then left
        const nextIndex = Math.min(index, newTabs.length - 1)
        nextActiveId = newTabs[nextIndex].id
      } else if (state.activeTabId !== id) {
        nextActiveId = state.activeTabId
      }

      set({ tabs: newTabs, activeTabId: nextActiveId })
    },

    closeTabs: (ids) => {
      const state = get()
      const idSet = new Set(ids)
      const newTabs = state.tabs.filter((t) => !idSet.has(t.id))

      let nextActiveId: string | null = null
      if (state.activeTabId && idSet.has(state.activeTabId)) {
        // Active tab was closed — pick nearest surviving neighbor
        const oldIndex = state.tabs.findIndex((t) => t.id === state.activeTabId)
        if (newTabs.length > 0) {
          const nextIndex = Math.min(oldIndex, newTabs.length - 1)
          nextActiveId = newTabs[nextIndex].id
        }
      } else {
        nextActiveId = state.activeTabId
      }

      set({ tabs: newTabs, activeTabId: nextActiveId })
    },

    setActiveTab: (id) => {
      set({ activeTabId: id })
    },

    pinTab: (id) => {
      const state = get()
      set({
        tabs: state.tabs.map((t) =>
          t.id === id ? { ...t, isPreview: false } : t
        ),
      })
    },

    updateContent: (id, content) => {
      const state = get()
      const tab = state.tabs.find((t) => t.id === id)
      if (!tab) return

      // Auto-pin: editing content converts preview to normal tab
      set({
        tabs: state.tabs.map((t) =>
          t.id === id ? { ...t, content, isPreview: false } : t
        ),
      })
    },

    markSaved: (id, content) => {
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id ? { ...t, savedContent: content } : t
        ),
      }))
    },

    reloadContent: (id, content) => {
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id ? { ...t, content, savedContent: content } : t
        ),
      }))
    },

    renameTab: (oldId, newId, newName) => {
      const state = get()
      set({
        tabs: state.tabs.map((t) =>
          t.id === oldId ? { ...t, id: newId, name: newName } : t
        ),
        activeTabId: state.activeTabId === oldId ? newId : state.activeTabId,
      })
    },

    rebasePaths: (oldPrefix, newPrefix) => {
      const state = get()
      const newTabs = state.tabs.map((t) => {
        // Match exact path or children (oldPrefix + '/')
        if (t.id === oldPrefix || t.id.startsWith(oldPrefix + '/')) {
          const newId = newPrefix + t.id.slice(oldPrefix.length)
          const lastSlash = newId.lastIndexOf('/')
          const newName = lastSlash === -1 ? newId : newId.slice(lastSlash + 1)
          const parentPath = lastSlash === -1 ? '' : newId.slice(0, lastSlash)
          const parentSlash = parentPath.lastIndexOf('/')
          const newParentName = parentSlash === -1 ? parentPath : parentPath.slice(parentSlash + 1)
          return { ...t, id: newId, name: newName, parentName: newParentName }
        }
        return t
      })

      let newActiveTabId = state.activeTabId
      if (newActiveTabId && (newActiveTabId === oldPrefix || newActiveTabId.startsWith(oldPrefix + '/'))) {
        newActiveTabId = newPrefix + newActiveTabId.slice(oldPrefix.length)
      }

      set({ tabs: newTabs, activeTabId: newActiveTabId })
    },

    updateScrollPosition: (id, scrollTop) => {
      set((state) => ({
        tabs: state.tabs.map((t) => (t.id === id ? { ...t, scrollTop } : t)),
      }))
    },

    reorderTabs: (fromIndex, toIndex) => {
      const state = get()
      if (
        fromIndex < 0 ||
        fromIndex >= state.tabs.length ||
        toIndex < 0 ||
        toIndex >= state.tabs.length ||
        fromIndex === toIndex
      ) {
        return
      }

      const newTabs = [...state.tabs]
      const [moved] = newTabs.splice(fromIndex, 1)
      newTabs.splice(toIndex, 0, moved)
      set({ tabs: newTabs })
    },

    closeAllTabs: () => {
      set({ tabs: [], activeTabId: null })
    },

    getTabsUnderPath: (pathPrefix) => {
      const state = get()
      return state.tabs.filter(
        (t) => t.id === pathPrefix || t.id.startsWith(pathPrefix + '/')
      )
    },

    getSessionSnapshot: () => {
      const state = get()
      return {
        activeTabId: state.activeTabId,
        tabs: state.tabs.map((t) => ({
          id: t.id,
          name: t.name,
          parentName: t.parentName,
          isPreview: t.isPreview,
        })),
      }
    },
  }))
)

// Selector hooks for optimized re-renders
export const useTabs = (): TabItem[] => useTabStore((s) => s.tabs)
export const useActiveTabId = (): string | null => useTabStore((s) => s.activeTabId)
export const useActiveTab = (): TabItem | null => {
  const tabs = useTabStore((s) => s.tabs)
  const activeTabId = useTabStore((s) => s.activeTabId)
  return tabs.find((t) => t.id === activeTabId) ?? null
}
export const useDuplicateNames = (): Set<string> => {
  const tabs = useTabStore((s) => s.tabs)
  const nameCount = new Map<string, number>()
  for (const tab of tabs) {
    nameCount.set(tab.name, (nameCount.get(tab.name) ?? 0) + 1)
  }
  const dupes = new Set<string>()
  for (const [name, count] of nameCount) {
    if (count > 1) dupes.add(name)
  }
  return dupes
}

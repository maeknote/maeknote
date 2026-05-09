import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type { FrontmatterViewMode, TabItem, TabOpenPayload } from '../types'
import type { PersistedTab } from '@shared/types'
import { useHeadingCollapseStore } from './headingCollapseStore'
import { validateFrontmatterYaml } from '../utils/frontmatter'
import { useRecentFilesStore } from '../../search/stores/recentFilesStore'

interface ClosedTabSnapshot {
  tab: TabItem
  scrollTop: number
}

interface CloseTabOptions {
  preserveInHistory?: boolean
}

interface TabState {
  tabs: TabItem[]
  activeTabId: string | null
  scrollPositionsByTabId: Record<string, number>
  recentlyClosedTabs: ClosedTabSnapshot[]

  // Actions
  openTab: (
    id: string,
    name: string,
    parentName: string,
    payload: TabOpenPayload,
    isEphemeral: boolean
  ) => void
  closeTab: (id: string, options?: CloseTabOptions) => void
  closeTabs: (ids: string[], options?: CloseTabOptions) => void
  setActiveTab: (id: string) => void
  pinTab: (id: string) => void
  updateBodyContent: (id: string, content: string) => void
  updateFrontmatterRaw: (id: string, raw: string) => void
  toggleFrontmatterExpanded: (id: string) => void
  setFrontmatterViewMode: (id: string, mode: FrontmatterViewMode) => void
  markSaved: (id: string) => void
  reloadContent: (id: string, payload: TabOpenPayload) => void
  /**
   * Re-align the dirty baseline to a normalized snapshot (typically captured from
   * Tiptap immediately after mount). Sets bodyContent, savedBodyContent, and
   * diskNormalizedBody all to the same value so the tab is considered clean.
   */
  rebaseSaved: (id: string, normalizedBody: string) => void
  /**
   * Update the cached on-disk file content (raw, including frontmatter). Called after
   * we successfully write to disk and when an external change is detected.
   */
  setDiskFileContent: (id: string, raw: string) => void
  renameTab: (oldId: string, newId: string, newName: string) => void
  rebasePaths: (oldPrefix: string, newPrefix: string) => void
  updateScrollPosition: (id: string, scrollTop: number) => void
  invalidatePreview: (id: string) => void
  setPreviewFormat: (id: string, previewFormat: TabItem['previewFormat']) => void
  reorderTabs: (fromIndex: number, toIndex: number) => void
  closeAllTabs: (options?: CloseTabOptions) => void
  reopenLastClosedTab: () => boolean
  getTabsUnderPath: (pathPrefix: string) => TabItem[]
  getSessionSnapshot: () => { activeTabId: string | null; tabs: PersistedTab[] }
}

const MAX_RECENTLY_CLOSED_TABS = 20

function buildRecentlyClosedTabs(
  current: ClosedTabSnapshot[],
  nextEntries: ClosedTabSnapshot[]
): ClosedTabSnapshot[] {
  if (nextEntries.length === 0) return current

  const nextIds = new Set(nextEntries.map((entry) => entry.tab.id))
  const deduped = current.filter((entry) => !nextIds.has(entry.tab.id))
  return [...deduped, ...nextEntries].slice(-MAX_RECENTLY_CLOSED_TABS)
}

export const useTabStore = create<TabState>()(
  subscribeWithSelector((set, get) => ({
    tabs: [],
    activeTabId: null,
    scrollPositionsByTabId: {},
    recentlyClosedTabs: [],

    openTab: (id, name, parentName, payload, isEphemeral) => {
      const state = get()

      useRecentFilesStore.getState().recordOpen(id)

      // Already open → activate (and pin if requested as non-ephemeral)
      const existingIndex = state.tabs.findIndex((t) => t.id === id)
      if (existingIndex !== -1) {
        if (!isEphemeral && state.tabs[existingIndex].isEphemeral) {
          // Pin the existing ephemeral tab
          set({
            tabs: state.tabs.map((t) => (t.id === id ? { ...t, isEphemeral: false } : t)),
            activeTabId: id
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
        bodyContent: payload.bodyContent,
        savedBodyContent: payload.bodyContent,
        frontmatter: payload.frontmatter,
        viewKind: payload.viewKind,
        previewFormat: payload.previewFormat,
        previewNonce: 0,
        isEphemeral,
        diskFileContent: payload.diskFileContent,
        diskNormalizedBody: ''
      }

      // If opening as ephemeral and an ephemeral tab already exists → replace it in-place
      if (isEphemeral) {
        const ephemeralIndex = state.tabs.findIndex((t) => t.isEphemeral)
        if (ephemeralIndex !== -1) {
          const newTabs = [...state.tabs]
          const replacedTabId = newTabs[ephemeralIndex].id
          newTabs[ephemeralIndex] = newTab

          const nextScrollPositions = { ...state.scrollPositionsByTabId }
          if (replacedTabId !== id) {
            delete nextScrollPositions[replacedTabId]
            useHeadingCollapseStore.getState().clearTab(replacedTabId)
          }

          set({
            tabs: newTabs,
            activeTabId: id,
            scrollPositionsByTabId: nextScrollPositions
          })
          return
        }
      }

      // Otherwise, add new tab at the end
      set({
        tabs: [...state.tabs, newTab],
        activeTabId: id
      })
    },

    closeTab: (id, options) => {
      const state = get()
      const index = state.tabs.findIndex((t) => t.id === id)
      if (index === -1) return

      const preserveInHistory = options?.preserveInHistory ?? true
      const closedTab = state.tabs[index]
      const newTabs = state.tabs.filter((t) => t.id !== id)
      const nextScrollPositions = { ...state.scrollPositionsByTabId }
      const scrollTop = state.scrollPositionsByTabId[id] ?? 0
      delete nextScrollPositions[id]
      useHeadingCollapseStore.getState().clearTab(id)

      // Determine next active tab
      let nextActiveId: string | null = null
      if (state.activeTabId === id && newTabs.length > 0) {
        // Prefer right neighbor, then left
        const nextIndex = Math.min(index, newTabs.length - 1)
        nextActiveId = newTabs[nextIndex].id
      } else if (state.activeTabId !== id) {
        nextActiveId = state.activeTabId
      }

      set({
        tabs: newTabs,
        activeTabId: nextActiveId,
        scrollPositionsByTabId: nextScrollPositions,
        recentlyClosedTabs: preserveInHistory
          ? buildRecentlyClosedTabs(state.recentlyClosedTabs, [{ tab: closedTab, scrollTop }])
          : state.recentlyClosedTabs
      })
    },

    closeTabs: (ids, options) => {
      const state = get()
      const idSet = new Set(ids)
      const newTabs = state.tabs.filter((t) => !idSet.has(t.id))
      const nextScrollPositions = { ...state.scrollPositionsByTabId }
      const preserveInHistory = options?.preserveInHistory ?? false
      const closedTabs = state.tabs
        .filter((t) => idSet.has(t.id))
        .map((tab) => ({
          tab,
          scrollTop: state.scrollPositionsByTabId[tab.id] ?? 0
        }))

      for (const id of ids) {
        delete nextScrollPositions[id]
        useHeadingCollapseStore.getState().clearTab(id)
      }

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

      set({
        tabs: newTabs,
        activeTabId: nextActiveId,
        scrollPositionsByTabId: nextScrollPositions,
        recentlyClosedTabs: preserveInHistory
          ? buildRecentlyClosedTabs(state.recentlyClosedTabs, closedTabs)
          : state.recentlyClosedTabs
      })
    },

    setActiveTab: (id) => {
      set({ activeTabId: id })
    },

    pinTab: (id) => {
      const state = get()
      set({
        tabs: state.tabs.map((t) => (t.id === id ? { ...t, isEphemeral: false } : t))
      })
    },

    updateBodyContent: (id, content) => {
      const state = get()
      const tab = state.tabs.find((t) => t.id === id)
      if (!tab || tab.viewKind !== 'editor') return

      // Auto-pin: editing content converts preview to normal tab
      set({
        tabs: state.tabs.map((t) =>
          t.id === id ? { ...t, bodyContent: content, isEphemeral: false } : t
        )
      })
    },

    updateFrontmatterRaw: (id, raw) => {
      const state = get()
      const tab = state.tabs.find((t) => t.id === id)
      if (!tab || tab.viewKind !== 'editor') return

      set({
        tabs: state.tabs.map((t) =>
          t.id === id
            ? {
                ...t,
                frontmatter: {
                  ...t.frontmatter,
                  raw,
                  validationError: validateFrontmatterYaml(raw)
                },
                isEphemeral: false
              }
            : t
        )
      })
    },

    toggleFrontmatterExpanded: (id) => {
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id && t.viewKind === 'editor'
            ? {
                ...t,
                frontmatter: {
                  ...t.frontmatter,
                  expanded: !t.frontmatter.expanded
                }
              }
            : t
        )
      }))
    },

    setFrontmatterViewMode: (id, mode) => {
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id && t.viewKind === 'editor'
            ? {
                ...t,
                frontmatter: {
                  ...t.frontmatter,
                  viewMode: mode
                }
              }
            : t
        )
      }))
    },

    markSaved: (id) => {
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id && t.viewKind === 'editor'
            ? {
                ...t,
                savedBodyContent: t.bodyContent,
                diskNormalizedBody: t.bodyContent,
                frontmatter: {
                  ...t.frontmatter,
                  savedRaw: t.frontmatter.raw
                }
              }
            : t
        )
      }))
    },

    reloadContent: (id, payload) => {
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id && t.viewKind === 'editor'
            ? {
                ...t,
                bodyContent: payload.bodyContent,
                savedBodyContent: payload.bodyContent,
                diskFileContent: payload.diskFileContent,
                // Invalidated; EditorPane's setContent effect will repopulate via rebaseSaved.
                diskNormalizedBody: '',
                frontmatter: {
                  ...payload.frontmatter,
                  expanded: t.frontmatter.expanded,
                  viewMode: t.frontmatter.viewMode
                }
              }
            : t
        )
      }))
    },

    rebaseSaved: (id, normalizedBody) => {
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id && t.viewKind === 'editor'
            ? {
                ...t,
                bodyContent: normalizedBody,
                savedBodyContent: normalizedBody,
                diskNormalizedBody: normalizedBody
              }
            : t
        )
      }))
    },

    setDiskFileContent: (id, raw) => {
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id && t.viewKind === 'editor' ? { ...t, diskFileContent: raw } : t
        )
      }))
    },

    renameTab: (oldId, newId, newName) => {
      const state = get()
      const nextScrollPositions = { ...state.scrollPositionsByTabId }
      if (Object.prototype.hasOwnProperty.call(nextScrollPositions, oldId)) {
        nextScrollPositions[newId] = nextScrollPositions[oldId]
        delete nextScrollPositions[oldId]
      }
      useHeadingCollapseStore.getState().renameTab(oldId, newId)

      set({
        tabs: state.tabs.map((t) => (t.id === oldId ? { ...t, id: newId, name: newName } : t)),
        activeTabId: state.activeTabId === oldId ? newId : state.activeTabId,
        scrollPositionsByTabId: nextScrollPositions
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
      if (
        newActiveTabId &&
        (newActiveTabId === oldPrefix || newActiveTabId.startsWith(oldPrefix + '/'))
      ) {
        newActiveTabId = newPrefix + newActiveTabId.slice(oldPrefix.length)
      }

      const nextScrollPositions: Record<string, number> = {}
      for (const [tabId, scrollTop] of Object.entries(state.scrollPositionsByTabId)) {
        if (tabId === oldPrefix || tabId.startsWith(oldPrefix + '/')) {
          const newId = newPrefix + tabId.slice(oldPrefix.length)
          nextScrollPositions[newId] = scrollTop
        } else {
          nextScrollPositions[tabId] = scrollTop
        }
      }

      // Migrate heading collapse keys for rebased tabs
      for (const t of state.tabs) {
        if (t.id === oldPrefix || t.id.startsWith(oldPrefix + '/')) {
          const newId = newPrefix + t.id.slice(oldPrefix.length)
          useHeadingCollapseStore.getState().renameTab(t.id, newId)
        }
      }

      set({
        tabs: newTabs,
        activeTabId: newActiveTabId,
        scrollPositionsByTabId: nextScrollPositions
      })
    },

    updateScrollPosition: (id, scrollTop) => {
      set((state) => {
        const prev = state.scrollPositionsByTabId[id]
        if (prev !== undefined && Math.abs(prev - scrollTop) < 1) {
          return state
        }

        return {
          scrollPositionsByTabId: {
            ...state.scrollPositionsByTabId,
            [id]: scrollTop
          }
        }
      })
    },

    invalidatePreview: (id) => {
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id && t.viewKind === 'preview' ? { ...t, previewNonce: t.previewNonce + 1 } : t
        )
      }))
    },

    setPreviewFormat: (id, previewFormat) => {
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id && t.viewKind === 'preview'
            ? { ...t, previewFormat, previewNonce: t.previewNonce + 1 }
            : t
        )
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

    closeAllTabs: (options) => {
      const state = get()
      const preserveInHistory = options?.preserveInHistory ?? false
      const closedTabs = state.tabs.map((tab) => ({
        tab,
        scrollTop: state.scrollPositionsByTabId[tab.id] ?? 0
      }))

      for (const tab of state.tabs) {
        useHeadingCollapseStore.getState().clearTab(tab.id)
      }

      set({
        tabs: [],
        activeTabId: null,
        scrollPositionsByTabId: {},
        recentlyClosedTabs: preserveInHistory
          ? buildRecentlyClosedTabs(state.recentlyClosedTabs, closedTabs)
          : state.recentlyClosedTabs
      })
    },

    reopenLastClosedTab: () => {
      const state = get()
      const snapshot = state.recentlyClosedTabs[state.recentlyClosedTabs.length - 1]
      if (!snapshot) return false

      const { tab, scrollTop } = snapshot
      const payload: TabOpenPayload = {
        bodyContent: tab.bodyContent,
        frontmatter: { ...tab.frontmatter },
        viewKind: tab.viewKind,
        previewFormat: tab.previewFormat,
        diskFileContent: tab.diskFileContent
      }

      get().openTab(tab.id, tab.name, tab.parentName, payload, false)
      if (scrollTop > 0) {
        get().updateScrollPosition(tab.id, scrollTop)
      }

      set({
        recentlyClosedTabs: state.recentlyClosedTabs.slice(0, -1)
      })

      return true
    },

    getTabsUnderPath: (pathPrefix) => {
      const state = get()
      return state.tabs.filter((t) => t.id === pathPrefix || t.id.startsWith(pathPrefix + '/'))
    },

    getSessionSnapshot: () => {
      const state = get()
      const headingCollapseState = useHeadingCollapseStore.getState()
      return {
        activeTabId: state.activeTabId,
        tabs: state.tabs
          .filter((t) => !t.isPopup)
          .map((t) => {
            const collapsedHeadings = headingCollapseState.getCollapsed(t.id)
            return {
              id: t.id,
              name: t.name,
              parentName: t.parentName,
              isEphemeral: t.isEphemeral,
              viewKind: t.viewKind,
              ...(collapsedHeadings.length > 0 ? { collapsedHeadings } : {})
            }
          })
      }
    }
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

export const useTabScrollTop = (tabId: string | null): number =>
  useTabStore((s) => (tabId ? (s.scrollPositionsByTabId[tabId] ?? 0) : 0))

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

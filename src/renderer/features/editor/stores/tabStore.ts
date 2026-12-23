// Everything about open tabs. The store is one object; each file in tabs/ provides the state and
// actions of one concern.

import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type { EditorSplitLayout, EditorSplitPane, TabGroup, TabItem } from '../types'
import type { PersistedLayoutNode } from '@shared/types'
import { reconcileViewState } from '../utils/viewState'
import { flushEditBuffers, hasPendingEdits } from '../services/editBuffers'
import { createDocumentsSlice } from './tabs/documents'
import { createContentSlice } from './tabs/content'
import { createViewsSlice } from './tabs/views'
import { createTabBarSlice } from './tabs/tabBar'
import { createPreviewsSlice } from './tabs/previews'
import { createPathsSlice } from './tabs/paths'
import { createSessionSlice } from './tabs/session'
import type { TabState, TabStoreContext } from './tabs/types'

export { createTabSessionId } from './tabs/helpers'
export type { TabState } from './tabs/types'

export const useTabStore = create<TabState>()(
  subscribeWithSelector((rawSet, get) => {
    const set: TabStoreContext['set'] = (update) => {
      rawSet((state) =>
        reconcileViewState(state, typeof update === 'function' ? update(state) : update)
      )
    }
    let viewChangeSequence = 0
    const deferPendingViewChange: TabStoreContext['deferPendingViewChange'] = (action) => {
      const request = ++viewChangeSequence
      const state = get()
      const sessions = state.tabs.filter(
        (tab) =>
          state.splitPanes.some((pane) => pane.activeTabId === tab.id) &&
          hasPendingEdits(tab.sessionId)
      )
      if (!sessions.length) return false
      const origin = state.activeViewGroupId
      void Promise.all(sessions.map((tab) => flushEditBuffers(tab.sessionId)))
        .then(() => {
          if (request === viewChangeSequence && get().activeViewGroupId === origin) action()
        })
        .catch(() => {
          /* The input retains its validation error and pending value. */
        })
      return true
    }
    const context: TabStoreContext = { get, set, deferPendingViewChange }
    return {
      ...createDocumentsSlice(context),
      ...createContentSlice(context),
      ...createViewsSlice(context),
      ...createTabBarSlice(context),
      ...createPreviewsSlice(context),
      ...createPathsSlice(context),
      ...createSessionSlice(context)
    }
  })
)

// Selector hooks for optimized re-renders
export const useTabs = (): TabItem[] => useTabStore((s) => s.tabs)
export const useTabGroups = (): TabGroup[] => useTabStore((s) => s.tabGroups)
export const useSplitLayout = (): EditorSplitLayout | null => useTabStore((s) => s.splitLayout)
export const useSplitTree = (): PersistedLayoutNode => useTabStore((s) => s.splitTree)
export const useSplitPanes = (): EditorSplitPane[] => useTabStore((s) => s.splitPanes)
export const useActivePaneId = (): string => useTabStore((s) => s.activePaneId)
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

import { isPathAtOrUnder, pathKey, rebasePath } from '@shared/pathKey'
import { closeCsv, hasCsvSession, rebaseCsv } from '@renderer/features/spreadsheet'
import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type {
  EditorSplitLayout,
  EditorSplitPane,
  FrontmatterViewMode,
  TabGroup,
  TabItem,
  TabOpenPayload,
  TabSaveState
} from '../types'
import type {
  FileBaseline,
  PersistedEditorSplitState,
  PersistedViewGroup,
  PersistedTab,
  PersistedTabGroup
} from '@shared/types'
import { useHeadingCollapseStore } from './headingCollapseStore'
import {
  assessEditableContent,
  isEditableMarkdownTab,
  isTabDirty,
  validateFrontmatterYaml
} from '../utils/frontmatter'
import { useRecentFilesStore } from '../../search/stores/recentFilesStore'
import { hasPendingEdits } from '../services/editBuffers'

interface ClosedTabSnapshot {
  tab: TabItem
  scrollTop: number
}

interface CloseTabOptions {
  preserveInHistory?: boolean
}

interface TabState {
  tabs: TabItem[]
  tabGroups: TabGroup[]
  splitLayout: EditorSplitLayout
  splitPanes: EditorSplitPane[]
  activePaneId: string
  activeTabId: string | null
  scrollPositionsByTabId: Record<string, number>
  previewScalesByTabId: Record<string, number>
  recentlyClosedTabs: ClosedTabSnapshot[]

  viewGroups: PersistedViewGroup[]
  activeViewGroupId: string
  splitSizes: Record<string, number[]>
  saveViewGroup: () => void
  activateViewGroup: (id: string) => void
  closeViewGroup: (id: string) => void
  restoreViewGroups: (groups: PersistedViewGroup[] | undefined, activeId?: string) => void
  updateSplitSizes: (key: string, sizes: number[]) => void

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
  /** Re-align the dirty baseline to the current content without writing. */
  markSaved: (id: string) => void
  /**
   * Record a completed write. Uses the content snapshot that was written, not
   * the tab's current content, so input typed during the write stays dirty.
   */
  applySaveResult: (
    sessionId: string,
    written: {
      bodyContent: string
      frontmatterRaw: string | null
      fileContent: string
      baseline: FileBaseline
    }
  ) => void
  setTabSaveState: (sessionId: string, saveState: TabSaveState | undefined) => void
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
  updatePreviewScale: (id: string, scale: number) => void
  invalidatePreview: (id: string) => void
  setPreviewFormat: (id: string, previewFormat: TabItem['previewFormat']) => void
  reorderTabs: (fromIndex: number, toIndex: number) => void
  createTabGroup: (tabIds: string[]) => string | null
  moveTabToGroup: (tabId: string, groupId: string | null) => void
  moveTabToBarPosition: (tabId: string, position: number) => void
  moveTabToGroupAtIndex: (tabId: string, groupId: string, index: number) => void
  moveGroupToBarPosition: (groupId: string, position: number) => void
  updateTabGroup: (groupId: string, updates: Partial<Pick<TabGroup, 'title' | 'color'>>) => void
  toggleTabGroupCollapsed: (groupId: string) => void
  ungroupTabs: (groupId: string) => void
  setTabGroups: (groups: PersistedTabGroup[]) => void
  setSplitLayout: (layout: EditorSplitLayout) => void
  setActivePane: (paneId: string) => void
  setEditorSplitState: (splitState: PersistedEditorSplitState | undefined) => void
  closeAllTabs: (options?: CloseTabOptions) => void
  reopenLastClosedTab: () => boolean
  getTabsUnderPath: (pathPrefix: string) => TabItem[]
  getSessionSnapshot: () => {
    activeTabId: string | null
    tabs: PersistedTab[]
    tabGroups: PersistedTabGroup[]
    editorSplit: PersistedEditorSplitState
    viewGroups: PersistedViewGroup[]
    activeViewGroupId: string
  }
}

const MAX_RECENTLY_CLOSED_TABS = 20

export function createTabSessionId(): string {
  return `session-${crypto.randomUUID()}`
}
const TAB_GROUP_COLORS = ['#C04E3E', '#6B7280', '#2563EB', '#059669', '#D97706', '#7C3AED']
const MAIN_PANE_ID = 'pane-main'

function paneCountForLayout(layout: EditorSplitLayout): number {
  switch (layout) {
    case 'columns-2':
    case 'rows-2':
      return 2
    case 'columns-3':
    case 'rows-3':
      return 3
    case 'grid-2x2':
      return 4
    case 'single':
      return 1
  }
}

function createPaneId(index: number): string {
  return index === 0 ? MAIN_PANE_ID : `pane-${index + 1}`
}

function buildRecentlyClosedTabs(
  current: ClosedTabSnapshot[],
  nextEntries: ClosedTabSnapshot[]
): ClosedTabSnapshot[] {
  if (nextEntries.length === 0) return current

  const nextIds = new Set(nextEntries.map((entry) => entry.tab.id))
  const deduped = current.filter((entry) => !nextIds.has(entry.tab.id))
  return [...deduped, ...nextEntries].slice(-MAX_RECENTLY_CLOSED_TABS)
}

function pruneTabGroups(groups: TabGroup[], validTabIds: Set<string>): TabGroup[] {
  return groups
    .map((group) => ({
      ...group,
      tabIds: group.tabIds.filter((tabId) => validTabIds.has(tabId))
    }))
    .filter((group) => group.tabIds.length > 0)
}

function removeTabIdsFromGroups(groups: TabGroup[], tabIds: Set<string>): TabGroup[] {
  return groups
    .map((group) => ({
      ...group,
      tabIds: group.tabIds.filter((tabId) => !tabIds.has(tabId))
    }))
    .filter((group) => group.tabIds.length > 0)
}

type TabBarItemSnapshot =
  | { type: 'tab'; id: string; tabIds: string[] }
  | { type: 'group'; id: string; tabIds: string[] }

function clampIndex(index: number, min: number, max: number): number {
  return Math.max(min, Math.min(index, max))
}

function getVisibleTabIds(tabs: TabItem[]): string[] {
  return tabs.filter((tab) => !tab.isPopup).map((tab) => tab.id)
}

function reorderVisibleTabs(tabs: TabItem[], visibleIds: string[]): TabItem[] {
  const tabById = new Map(tabs.map((tab) => [tab.id, tab]))
  const nextVisibleTabs = visibleIds
    .map((tabId) => tabById.get(tabId))
    .filter((tab): tab is TabItem => Boolean(tab))

  let visibleIndex = 0
  return tabs.map((tab) => {
    if (tab.isPopup) return tab
    return nextVisibleTabs[visibleIndex++] ?? tab
  })
}

function buildTabBarItemsFromIds(
  tabIds: string[],
  groups: TabGroup[],
  validTabIds = tabIds
): TabBarItemSnapshot[] {
  const validTabIdSet = new Set(validTabIds)
  const groupByTabId = new Map<string, TabGroup>()
  for (const group of groups) {
    for (const tabId of group.tabIds) {
      groupByTabId.set(tabId, group)
    }
  }

  const renderedGroupIds = new Set<string>()
  const items: TabBarItemSnapshot[] = []

  for (const tabId of tabIds) {
    const group = groupByTabId.get(tabId)
    if (!group) {
      items.push({ type: 'tab', id: tabId, tabIds: [tabId] })
      continue
    }

    if (renderedGroupIds.has(group.id)) continue
    renderedGroupIds.add(group.id)
    items.push({
      type: 'group',
      id: group.id,
      tabIds: group.tabIds.filter((groupTabId) => validTabIdSet.has(groupTabId))
    })
  }

  return items.filter((item) => item.tabIds.length > 0)
}

function flattenTabBarItems(items: TabBarItemSnapshot[]): string[] {
  return items.flatMap((item) => item.tabIds)
}

function flattenVisibleIdsByGroups(
  tabIds: string[],
  groups: TabGroup[],
  validTabIds = tabIds
): string[] {
  return flattenTabBarItems(buildTabBarItemsFromIds(tabIds, groups, validTabIds))
}

function orderGroupsByVisiblePosition(groups: TabGroup[], visibleIds: string[]): TabGroup[] {
  const positionByGroupId = new Map<string, number>()
  buildTabBarItemsFromIds(visibleIds, groups).forEach((item, index) => {
    if (item.type === 'group') positionByGroupId.set(item.id, index)
  })

  return [...groups].sort(
    (a, b) =>
      (positionByGroupId.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
      (positionByGroupId.get(b.id) ?? Number.MAX_SAFE_INTEGER)
  )
}

function createPanesForLayout(
  layout: EditorSplitLayout,
  tabs: TabItem[],
  activeTabId: string | null
): { panes: EditorSplitPane[]; activePaneId: string; activeTabId: string | null } {
  const visibleTabIds = tabs.filter((tab) => !tab.isPopup).map((tab) => tab.id)
  const count = paneCountForLayout(layout)

  if (count === 1) {
    return {
      panes: [{ id: MAIN_PANE_ID, tabIds: visibleTabIds, activeTabId }],
      activePaneId: MAIN_PANE_ID,
      activeTabId
    }
  }

  const panes = Array.from({ length: count }, (_, index) => ({
    id: createPaneId(index),
    tabIds: [] as string[],
    activeTabId: null as string | null
  }))

  visibleTabIds.forEach((tabId, index) => {
    panes[index % count].tabIds.push(tabId)
  })

  for (const pane of panes) {
    pane.activeTabId = pane.tabIds[0] ?? null
  }

  let activePaneId = panes[0].id
  if (activeTabId) {
    const activePane = panes.find((pane) => pane.tabIds.includes(activeTabId))
    if (activePane) {
      activePane.activeTabId = activeTabId
      activePaneId = activePane.id
    }
  }

  return { panes, activePaneId, activeTabId }
}

function removeTabIdsFromPanes(panes: EditorSplitPane[], tabIds: Set<string>): EditorSplitPane[] {
  return panes.map((pane) => {
    const nextTabIds = pane.tabIds.filter((tabId) => !tabIds.has(tabId))
    const nextActiveTabId =
      pane.activeTabId && nextTabIds.includes(pane.activeTabId)
        ? pane.activeTabId
        : (nextTabIds[0] ?? null)
    return {
      ...pane,
      tabIds: nextTabIds,
      activeTabId: nextActiveTabId
    }
  })
}

function getValidActivePaneId(panes: EditorSplitPane[], activePaneId: string): string {
  return panes.some((pane) => pane.id === activePaneId) ? activePaneId : MAIN_PANE_ID
}

function showTabInPane(panes: EditorSplitPane[], paneId: string, tabId: string): EditorSplitPane[] {
  return panes.map((pane) => {
    if (pane.id !== paneId) {
      return pane
    }

    const tabIds = pane.tabIds.includes(tabId) ? pane.tabIds : [...pane.tabIds, tabId]
    return {
      ...pane,
      tabIds,
      activeTabId: tabId
    }
  })
}

function removeTabIdFromAllPanes(panes: EditorSplitPane[], tabId: string): EditorSplitPane[] {
  return panes.map((pane) => {
    const tabIds = pane.tabIds.filter((id) => id !== tabId)
    return {
      ...pane,
      tabIds,
      activeTabId: pane.activeTabId === tabId ? (tabIds[0] ?? null) : pane.activeTabId
    }
  })
}

function validSplitSizes(value: unknown): Record<string, number[]> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value).filter(
      ([key, sizes]) =>
        key.length < 100 &&
        Array.isArray(sizes) &&
        sizes.length >= 2 &&
        sizes.length <= 4 &&
        sizes.every(
          (size) => typeof size === 'number' && Number.isFinite(size) && size > 0 && size < 100
        )
    )
  )
}

function remapViewGroup(
  group: PersistedViewGroup,
  oldPath: string,
  newPath: string
): PersistedViewGroup {
  const remap = (id: string): string => rebasePath(id, oldPath, newPath)
  return {
    ...group,
    panes: group.panes.map((pane) => ({
      ...pane,
      tabIds: pane.tabIds.map(remap),
      activeTabId: pane.activeTabId ? remap(pane.activeTabId) : null
    }))
  }
}

export const useTabStore = create<TabState>()(
  subscribeWithSelector((set, get) => ({
    tabs: [],
    viewGroups: [],
    activeViewGroupId: 'view-main',
    splitSizes: {},
    saveViewGroup: () => {
      const state = get()
      const saved = {
        id: state.activeViewGroupId,
        title: `View ${state.viewGroups.length + 1}`,
        layout: state.splitLayout,
        panes: state.splitPanes,
        activePaneId: state.activePaneId,
        sizes: state.splitSizes
      }
      const held = new Set(state.splitPanes.flatMap((pane) => pane.tabIds))
      set({
        tabs: state.tabs.map((tab) =>
          held.has(tab.id) && tab.isEphemeral ? { ...tab, isEphemeral: false } : tab
        )
      })
      const existing = state.viewGroups.find((group) => group.id === saved.id)
      set({
        viewGroups: existing
          ? state.viewGroups.map((group) =>
              group.id === saved.id ? { ...saved, title: group.title } : group
            )
          : [...state.viewGroups, saved]
      })
    },
    activateViewGroup: (id) => {
      get().saveViewGroup()
      const group = get().viewGroups.find((candidate) => candidate.id === id)
      if (!group) return
      get().setEditorSplitState(group)
      set({ activeViewGroupId: id, splitSizes: validSplitSizes(group.sizes) })
    },
    closeViewGroup: (id) => {
      const state = get()
      if (state.activeViewGroupId === id) {
        const next = state.viewGroups.find((group) => group.id !== id)
        if (next) state.activateViewGroup(next.id)
        else {
          get().setSplitLayout('single')
          set({ activeViewGroupId: `view-${crypto.randomUUID()}` })
        }
      }
      set((current) => ({ viewGroups: current.viewGroups.filter((group) => group.id !== id) }))
    },
    restoreViewGroups: (groups, activeId) => {
      const state = get()
      const valid = new Set(state.tabs.filter((tab) => !tab.isPopup).map((tab) => tab.id))
      const layouts = new Set(['single', 'columns-2', 'columns-3', 'rows-2', 'rows-3', 'grid-2x2'])
      const groupIds = new Set<string>()
      const cleaned = (Array.isArray(groups) ? groups : [])
        .filter(
          (group) =>
            group &&
            typeof group.id === 'string' &&
            typeof group.title === 'string' &&
            layouts.has(group.layout) &&
            Array.isArray(group.panes)
        )
        .filter((group) => {
          if (groupIds.has(group.id)) return false
          groupIds.add(group.id)
          return true
        })
        .slice(0, 50)
        .map((group) => ({
          ...group,
          panes: group.panes
            .filter((pane) => pane && typeof pane.id === 'string' && Array.isArray(pane.tabIds))
            .map((pane) => {
              const tabIds = [...new Set(pane.tabIds.filter((id) => valid.has(id)))]
              return {
                ...pane,
                tabIds,
                activeTabId:
                  pane.activeTabId && tabIds.includes(pane.activeTabId)
                    ? pane.activeTabId
                    : (tabIds[0] ?? null)
              }
            })
        }))
      set({
        viewGroups: cleaned,
        activeViewGroupId: cleaned.some((group) => group.id === activeId)
          ? activeId!
          : (cleaned[0]?.id ?? 'view-main')
      })
      const active = cleaned.find((group) => group.id === get().activeViewGroupId)
      if (active) {
        get().setEditorSplitState(active)
        set({ splitSizes: validSplitSizes(active.sizes) })
      }
    },
    updateSplitSizes: (key, sizes) => {
      if (!sizes.length || sizes.some((size) => !Number.isFinite(size) || size <= 0)) return
      set((state) => {
        const current = state.splitSizes[key]
        if (
          current?.length === sizes.length &&
          current.every((value, index) => Math.abs(value - sizes[index]) < 0.01)
        )
          return state
        return { splitSizes: { ...state.splitSizes, [key]: sizes } }
      })
    },
    tabGroups: [],
    splitLayout: 'single',
    splitPanes: [{ id: MAIN_PANE_ID, tabIds: [], activeTabId: null }],
    activePaneId: MAIN_PANE_ID,
    activeTabId: null,
    scrollPositionsByTabId: {},
    previewScalesByTabId: {},
    recentlyClosedTabs: [],

    openTab: (id, name, parentName, payload, isEphemeral) => {
      const state = get()

      useRecentFilesStore.getState().recordOpen(id)

      // Already open -> show it in the currently focused pane.
      const existingIndex = state.tabs.findIndex((t) => pathKey(t.id) === pathKey(id))
      if (existingIndex !== -1) id = state.tabs[existingIndex].id
      if (existingIndex !== -1) {
        const activePaneId = getValidActivePaneId(state.splitPanes, state.activePaneId)
        const splitPanes = showTabInPane(state.splitPanes, activePaneId, id)
        if (!isEphemeral && state.tabs[existingIndex].isEphemeral) {
          // Pin the existing ephemeral tab
          set({
            tabs: state.tabs.map((t) => (t.id === id ? { ...t, isEphemeral: false } : t)),
            activeTabId: id,
            activePaneId,
            splitPanes
          })
        } else {
          set({ activeTabId: id, activePaneId, splitPanes })
        }
        return
      }

      const newTab: TabItem = {
        ...payload,
        id,
        sessionId: createTabSessionId(),
        name,
        parentName,
        savedBodyContent: payload.bodyContent,
        previewNonce: 0,
        isEphemeral,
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
          const nextPreviewScales = { ...state.previewScalesByTabId }
          if (replacedTabId !== id) {
            void closeCsv(replacedTabId)
            delete nextScrollPositions[replacedTabId]
            delete nextPreviewScales[replacedTabId]
          }

          set({
            tabs: newTabs,
            activeTabId: id,
            activePaneId: getValidActivePaneId(state.splitPanes, state.activePaneId),
            splitPanes: showTabInPane(
              removeTabIdFromAllPanes(state.splitPanes, replacedTabId),
              getValidActivePaneId(state.splitPanes, state.activePaneId),
              id
            ),
            scrollPositionsByTabId: nextScrollPositions,
            previewScalesByTabId: nextPreviewScales
          })
          return
        }
      }

      // Otherwise, add new tab at the end
      set({
        tabs: [...state.tabs, newTab],
        activeTabId: id,
        activePaneId: getValidActivePaneId(state.splitPanes, state.activePaneId),
        splitPanes: showTabInPane(
          state.splitPanes,
          getValidActivePaneId(state.splitPanes, state.activePaneId),
          id
        )
      })
    },

    closeTab: (id, options) => {
      if (hasCsvSession(id)) {
        void closeCsv(id).then((ok) => {
          if (ok) get().closeTab(id, options)
        })
        return
      }
      const state = get()
      const index = state.tabs.findIndex((t) => t.id === id)
      if (index === -1) return

      const preserveInHistory = options?.preserveInHistory ?? true
      const closedTab = state.tabs[index]
      const newTabs = state.tabs.filter((t) => t.id !== id)
      const nextScrollPositions = { ...state.scrollPositionsByTabId }
      const nextPreviewScales = { ...state.previewScalesByTabId }
      const scrollTop = state.scrollPositionsByTabId[id] ?? 0
      delete nextScrollPositions[id]
      delete nextPreviewScales[id]

      // Determine next active tab
      let nextActiveId: string | null = null
      if (state.activeTabId === id && newTabs.length > 0) {
        // Prefer right neighbor, then left
        const nextIndex = Math.min(index, newTabs.length - 1)
        nextActiveId = newTabs[nextIndex].id
      } else if (state.activeTabId !== id) {
        nextActiveId = state.activeTabId
      }

      const nextSplitPanes = removeTabIdsFromPanes(state.splitPanes, new Set([id]))
      const activePaneId = getValidActivePaneId(nextSplitPanes, state.activePaneId)
      nextActiveId =
        nextSplitPanes.find((pane) => pane.id === activePaneId)?.activeTabId ?? nextActiveId

      set({
        tabs: newTabs,
        viewGroups: state.viewGroups.map((group) => ({
          ...group,
          panes: removeTabIdsFromPanes(
            group.panes,
            new Set(
              state.tabs
                .filter((tab) => !newTabs.some((next) => next.id === tab.id))
                .map((tab) => tab.id)
            )
          )
        })),
        activeTabId: nextActiveId,
        activePaneId,
        splitPanes: nextSplitPanes,
        scrollPositionsByTabId: nextScrollPositions,
        previewScalesByTabId: nextPreviewScales,
        tabGroups: removeTabIdsFromGroups(state.tabGroups, new Set([id])),
        recentlyClosedTabs: preserveInHistory
          ? buildRecentlyClosedTabs(state.recentlyClosedTabs, [{ tab: closedTab, scrollTop }])
          : state.recentlyClosedTabs
      })
    },

    closeTabs: (ids, options) => {
      if (ids.some(hasCsvSession)) {
        void (async () => {
          for (const id of ids) if (!(await closeCsv(id))) return
          get().closeTabs(ids, options)
        })()
        return
      }
      const state = get()
      const idSet = new Set(ids)
      const newTabs = state.tabs.filter((t) => !idSet.has(t.id))
      const nextScrollPositions = { ...state.scrollPositionsByTabId }
      const nextPreviewScales = { ...state.previewScalesByTabId }
      const preserveInHistory = options?.preserveInHistory ?? false
      const closedTabs = state.tabs
        .filter((t) => idSet.has(t.id))
        .map((tab) => ({
          tab,
          scrollTop: state.scrollPositionsByTabId[tab.id] ?? 0
        }))

      for (const id of ids) {
        delete nextScrollPositions[id]
        delete nextPreviewScales[id]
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

      const nextSplitPanes = removeTabIdsFromPanes(state.splitPanes, idSet)
      const activePaneId = getValidActivePaneId(nextSplitPanes, state.activePaneId)
      nextActiveId =
        nextSplitPanes.find((pane) => pane.id === activePaneId)?.activeTabId ?? nextActiveId

      set({
        tabs: newTabs,
        viewGroups: state.viewGroups.map((group) => ({
          ...group,
          panes: removeTabIdsFromPanes(
            group.panes,
            new Set(
              state.tabs
                .filter((tab) => !newTabs.some((next) => next.id === tab.id))
                .map((tab) => tab.id)
            )
          )
        })),
        activeTabId: nextActiveId,
        activePaneId,
        splitPanes: nextSplitPanes,
        scrollPositionsByTabId: nextScrollPositions,
        previewScalesByTabId: nextPreviewScales,
        tabGroups: removeTabIdsFromGroups(state.tabGroups, idSet),
        recentlyClosedTabs: preserveInHistory
          ? buildRecentlyClosedTabs(state.recentlyClosedTabs, closedTabs)
          : state.recentlyClosedTabs
      })
    },

    setActiveTab: (id) => {
      const state = get()
      const activePaneId = getValidActivePaneId(state.splitPanes, state.activePaneId)

      set({
        activeTabId: id,
        activePaneId,
        splitPanes: showTabInPane(state.splitPanes, activePaneId, id)
      })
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
      if (!tab || (!isEditableMarkdownTab(tab) && tab.previewFormat !== 'csv')) return
      if (isEditableMarkdownTab(tab) && assessEditableContent(tab, content)) {
        get().setTabSaveState(tab.sessionId, {
          ...(tab.saveState?.status === 'conflict' ? tab.saveState : { status: 'error' }),
          code: 'admission',
          message: 'This change exceeds the editing limit. Your existing note is unchanged.'
        })
        return
      }

      // Auto-pin: editing content converts preview to normal tab
      set({
        tabs: state.tabs.map((t) =>
          t.id === id && (isEditableMarkdownTab(t) || t.previewFormat === 'csv')
            ? {
                ...t,
                bodyContent: content,
                isEphemeral: false,
                saveState:
                  t.saveState?.code === 'admission'
                    ? t.saveState.status === 'conflict'
                      ? { ...t.saveState, code: undefined }
                      : undefined
                    : t.saveState
              }
            : t
        )
      })
    },

    updateFrontmatterRaw: (id, raw) => {
      const state = get()
      const tab = state.tabs.find((t) => t.id === id)
      if (!tab || !isEditableMarkdownTab(tab)) return
      if (assessEditableContent(tab, tab.bodyContent, raw)) {
        get().setTabSaveState(tab.sessionId, {
          ...(tab.saveState?.status === 'conflict' ? tab.saveState : { status: 'error' }),
          code: 'admission',
          message:
            'This property change exceeds the editing limit. Your existing note is unchanged.'
        })
        return
      }

      set({
        tabs: state.tabs.map((t) =>
          t.id === id
            ? {
                ...t,
                saveState:
                  t.saveState?.code === 'admission'
                    ? t.saveState.status === 'conflict'
                      ? { ...t.saveState, code: undefined }
                      : undefined
                    : t.saveState,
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
          t.id === id && isEditableMarkdownTab(t)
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
          t.id === id && isEditableMarkdownTab(t)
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
          t.id === id && isEditableMarkdownTab(t)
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

    applySaveResult: (sessionId, written) => {
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.sessionId === sessionId && isEditableMarkdownTab(t)
            ? {
                ...t,
                savedBodyContent: written.bodyContent,
                diskNormalizedBody: written.bodyContent,
                diskFileContent: written.fileContent,
                diskBaseline: written.baseline,
                frontmatter: { ...t.frontmatter, savedRaw: written.frontmatterRaw }
              }
            : t
        )
      }))
    },

    setTabSaveState: (sessionId, saveState) => {
      set((state) => ({
        tabs: state.tabs.map((t) => (t.sessionId === sessionId ? { ...t, saveState } : t))
      }))
    },

    reloadContent: (id, payload) => {
      set((state) => ({
        tabs: state.tabs.map((t): TabItem => {
          if (t.id !== id || (t.viewKind !== 'editor' && t.viewKind !== 'blocked')) return t
          if (payload.viewKind !== 'editor' && (isTabDirty(t) || hasPendingEdits(t.sessionId))) {
            return {
              ...t,
              saveState: {
                status: 'conflict',
                conflict: 'changed',
                message:
                  'The file on disk cannot be edited here. Your draft is preserved; save a copy or open the disk version in another app.'
              }
            }
          }
          const next = {
            savedBodyContent: payload.bodyContent,
            saveState: undefined,
            // Invalidated; EditorPane's setContent effect will repopulate via rebaseSaved.
            diskNormalizedBody: '',
            frontmatter: {
              ...payload.frontmatter,
              expanded: t.frontmatter.expanded,
              viewMode: t.frontmatter.viewMode
            }
          }
          if (payload.viewKind === 'blocked') return { ...t, ...payload, ...next }
          return { ...t, blockedReason: undefined, ...payload, ...next }
        })
      }))
    },

    rebaseSaved: (id, normalizedBody) => {
      set((state) => ({
        tabs: state.tabs.map((t) => {
          if (t.id !== id || !isEditableMarkdownTab(t)) return t
          // An editor remounting over unsaved edits (tab switch after a failed
          // save, reopened tab) must not turn those edits into the baseline.
          if (t.bodyContent !== t.savedBodyContent) {
            return { ...t, bodyContent: normalizedBody }
          }
          return {
            ...t,
            bodyContent: normalizedBody,
            savedBodyContent: normalizedBody,
            diskNormalizedBody: normalizedBody
          }
        })
      }))
    },

    setDiskFileContent: (id, raw) => {
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === id && (isEditableMarkdownTab(t) || t.previewFormat === 'csv')
            ? { ...t, diskFileContent: raw }
            : t
        )
      }))
    },

    renameTab: (oldId, newId, newName) => {
      const state = get()
      const nextScrollPositions = { ...state.scrollPositionsByTabId }
      const nextPreviewScales = { ...state.previewScalesByTabId }
      if (Object.prototype.hasOwnProperty.call(nextScrollPositions, oldId)) {
        nextScrollPositions[newId] = nextScrollPositions[oldId]
        delete nextScrollPositions[oldId]
      }
      if (Object.prototype.hasOwnProperty.call(nextPreviewScales, oldId)) {
        nextPreviewScales[newId] = nextPreviewScales[oldId]
        delete nextPreviewScales[oldId]
      }
      useHeadingCollapseStore.getState().movePath(oldId, newId)

      set({
        tabs: state.tabs.map((t) => (t.id === oldId ? { ...t, id: newId, name: newName } : t)),
        activeTabId: state.activeTabId === oldId ? newId : state.activeTabId,
        viewGroups: state.viewGroups.map((group) => remapViewGroup(group, oldId, newId)),
        splitPanes: state.splitPanes.map((pane) => ({
          ...pane,
          tabIds: pane.tabIds.map((tabId) => (tabId === oldId ? newId : tabId)),
          activeTabId: pane.activeTabId === oldId ? newId : pane.activeTabId
        })),
        tabGroups: state.tabGroups.map((group) => ({
          ...group,
          tabIds: group.tabIds.map((tabId) => (tabId === oldId ? newId : tabId))
        })),
        scrollPositionsByTabId: nextScrollPositions,
        previewScalesByTabId: nextPreviewScales
      })
    },

    rebasePaths: (oldPrefix, newPrefix) => {
      rebaseCsv(oldPrefix, newPrefix)
      const state = get()
      const newTabs = state.tabs.map((t) => {
        // Match exact path or children (oldPrefix + '/')
        if (isPathAtOrUnder(t.id, oldPrefix)) {
          const newId = rebasePath(t.id, oldPrefix, newPrefix)
          const lastSlash = newId.lastIndexOf('/')
          const newName = lastSlash === -1 ? newId : newId.slice(lastSlash + 1)
          const parentPath = lastSlash === -1 ? '' : newId.slice(0, lastSlash)
          const parentSlash = parentPath.lastIndexOf('/')
          const newParentName = parentSlash === -1 ? parentPath : parentPath.slice(parentSlash + 1)
          return {
            ...t,
            id: newId,
            name: newName,
            parentName: newParentName
          }
        }
        return t
      })

      let newActiveTabId = state.activeTabId
      if (newActiveTabId && isPathAtOrUnder(newActiveTabId, oldPrefix)) {
        newActiveTabId = rebasePath(newActiveTabId, oldPrefix, newPrefix)
      }

      const nextScrollPositions: Record<string, number> = {}
      for (const [tabId, scrollTop] of Object.entries(state.scrollPositionsByTabId)) {
        if (isPathAtOrUnder(tabId, oldPrefix)) {
          const newId = rebasePath(tabId, oldPrefix, newPrefix)
          nextScrollPositions[newId] = scrollTop
        } else {
          nextScrollPositions[tabId] = scrollTop
        }
      }

      const nextPreviewScales: Record<string, number> = {}
      for (const [tabId, scale] of Object.entries(state.previewScalesByTabId)) {
        if (isPathAtOrUnder(tabId, oldPrefix)) {
          const newId = rebasePath(tabId, oldPrefix, newPrefix)
          nextPreviewScales[newId] = scale
        } else {
          nextPreviewScales[tabId] = scale
        }
      }

      // Folds belong to notes, open or not: move every one under the prefix.
      useHeadingCollapseStore.getState().movePath(oldPrefix, newPrefix)

      set({
        tabs: newTabs,
        viewGroups: state.viewGroups.map((group) => remapViewGroup(group, oldPrefix, newPrefix)),
        activeTabId: newActiveTabId,
        splitPanes: state.splitPanes.map((pane) => ({
          ...pane,
          tabIds: pane.tabIds.map((tabId) =>
            isPathAtOrUnder(tabId, oldPrefix) ? rebasePath(tabId, oldPrefix, newPrefix) : tabId
          ),
          activeTabId:
            pane.activeTabId && isPathAtOrUnder(pane.activeTabId, oldPrefix)
              ? rebasePath(pane.activeTabId, oldPrefix, newPrefix)
              : pane.activeTabId
        })),
        tabGroups: state.tabGroups.map((group) => ({
          ...group,
          tabIds: group.tabIds.map((tabId) =>
            isPathAtOrUnder(tabId, oldPrefix) ? rebasePath(tabId, oldPrefix, newPrefix) : tabId
          )
        })),
        scrollPositionsByTabId: nextScrollPositions,
        previewScalesByTabId: nextPreviewScales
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

    updatePreviewScale: (id, scale) => {
      set((state) => {
        const prev = state.previewScalesByTabId[id]
        if (prev !== undefined && Math.abs(prev - scale) < 0.001) {
          return state
        }

        return {
          previewScalesByTabId: {
            ...state.previewScalesByTabId,
            [id]: scale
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

    createTabGroup: (tabIds) => {
      const state = get()
      const validIds = Array.from(
        new Set(tabIds.filter((tabId) => state.tabs.some((tab) => tab.id === tabId)))
      )
      if (validIds.length < 1) return null

      const groupId = `group-${Date.now().toString(36)}`
      const color = TAB_GROUP_COLORS[state.tabGroups.length % TAB_GROUP_COLORS.length]
      const title = `Group ${state.tabGroups.length + 1}`
      const tabIdSet = new Set(validIds)

      set({
        tabGroups: [
          ...removeTabIdsFromGroups(state.tabGroups, tabIdSet),
          { id: groupId, title, color, tabIds: validIds, collapsed: false }
        ]
      })

      return groupId
    },

    moveTabToGroup: (tabId, groupId) => {
      const state = get()
      if (!state.tabs.some((tab) => tab.id === tabId)) return

      const withoutTab = removeTabIdsFromGroups(state.tabGroups, new Set([tabId]))
      if (!groupId) {
        set({ tabGroups: withoutTab })
        return
      }

      set({
        tabGroups: withoutTab.map((group) =>
          group.id === groupId ? { ...group, tabIds: [...group.tabIds, tabId] } : group
        )
      })
    },

    moveTabToBarPosition: (tabId, position) => {
      const state = get()
      const tab = state.tabs.find((candidate) => candidate.id === tabId)
      if (!tab || tab.isPopup) return

      const visibleIds = getVisibleTabIds(state.tabs)
      const currentItems = buildTabBarItemsFromIds(visibleIds, state.tabGroups)
      const sourceItemIndex = currentItems.findIndex((item) => item.tabIds.includes(tabId))
      if (sourceItemIndex === -1) return

      const sourceItem = currentItems[sourceItemIndex]
      const withoutGroups = removeTabIdsFromGroups(state.tabGroups, new Set([tabId]))
      const withoutVisibleIds = visibleIds.filter((id) => id !== tabId)
      const itemsWithoutTab = buildTabBarItemsFromIds(withoutVisibleIds, withoutGroups)
      const adjustedPosition =
        sourceItem.type === 'tab' && position > sourceItemIndex ? position - 1 : position
      const insertIndex = clampIndex(adjustedPosition, 0, itemsWithoutTab.length)
      const nextItems = [...itemsWithoutTab]
      nextItems.splice(insertIndex, 0, { type: 'tab', id: tabId, tabIds: [tabId] })

      const nextVisibleIds = flattenTabBarItems(nextItems)
      set({
        tabs: reorderVisibleTabs(state.tabs, nextVisibleIds),
        tabGroups: orderGroupsByVisiblePosition(withoutGroups, nextVisibleIds)
      })
    },

    moveTabToGroupAtIndex: (tabId, groupId, index) => {
      const state = get()
      const tab = state.tabs.find((candidate) => candidate.id === tabId)
      if (!tab || tab.isPopup) return
      if (!state.tabGroups.some((group) => group.id === groupId)) return

      const nextGroups = state.tabGroups.map((group) => {
        const withoutTab = group.tabIds.filter((id) => id !== tabId)
        if (group.id !== groupId) {
          return { ...group, tabIds: withoutTab }
        }

        const insertIndex = clampIndex(index, 0, withoutTab.length)
        const nextTabIds = [...withoutTab]
        nextTabIds.splice(insertIndex, 0, tabId)
        return { ...group, tabIds: nextTabIds, collapsed: false }
      })

      const prunedGroups = pruneTabGroups(
        nextGroups,
        new Set(
          state.tabs.filter((candidate) => !candidate.isPopup).map((candidate) => candidate.id)
        )
      )
      const visibleIds = getVisibleTabIds(state.tabs)
      const nextVisibleIds = flattenVisibleIdsByGroups(
        visibleIds.filter((id) => id !== tabId),
        prunedGroups,
        visibleIds
      )

      set({
        tabs: reorderVisibleTabs(state.tabs, nextVisibleIds),
        tabGroups: orderGroupsByVisiblePosition(prunedGroups, nextVisibleIds)
      })
    },

    moveGroupToBarPosition: (groupId, position) => {
      const state = get()
      const group = state.tabGroups.find((candidate) => candidate.id === groupId)
      if (!group) return

      const visibleIds = getVisibleTabIds(state.tabs)
      const currentItems = buildTabBarItemsFromIds(visibleIds, state.tabGroups)
      const sourceIndex = currentItems.findIndex(
        (item) => item.type === 'group' && item.id === groupId
      )
      if (sourceIndex === -1) return

      const groupItem: TabBarItemSnapshot = {
        type: 'group',
        id: group.id,
        tabIds: group.tabIds.filter((tabId) => visibleIds.includes(tabId))
      }
      if (groupItem.tabIds.length === 0) return

      const itemsWithoutGroup = currentItems.filter(
        (item) => !(item.type === 'group' && item.id === groupId)
      )
      const adjustedPosition = position > sourceIndex ? position - 1 : position
      const insertIndex = clampIndex(adjustedPosition, 0, itemsWithoutGroup.length)
      const nextItems = [...itemsWithoutGroup]
      nextItems.splice(insertIndex, 0, groupItem)
      const nextVisibleIds = flattenTabBarItems(nextItems)

      set({
        tabs: reorderVisibleTabs(state.tabs, nextVisibleIds),
        tabGroups: orderGroupsByVisiblePosition(state.tabGroups, nextVisibleIds)
      })
    },

    updateTabGroup: (groupId, updates) => {
      set((state) => ({
        tabGroups: state.tabGroups.map((group) =>
          group.id === groupId
            ? {
                ...group,
                ...updates,
                title: updates.title?.trim() || group.title
              }
            : group
        )
      }))
    },

    toggleTabGroupCollapsed: (groupId) => {
      set((state) => ({
        tabGroups: state.tabGroups.map((group) =>
          group.id === groupId ? { ...group, collapsed: !group.collapsed } : group
        )
      }))
    },

    ungroupTabs: (groupId) => {
      set((state) => ({
        tabGroups: state.tabGroups.filter((group) => group.id !== groupId)
      }))
    },

    setTabGroups: (groups) => {
      const validTabIds = new Set(get().tabs.map((tab) => tab.id))
      set({
        tabGroups: pruneTabGroups(
          groups.map((group) => ({ ...group })),
          validTabIds
        )
      })
    },

    setSplitLayout: (layout) => {
      const state = get()
      const next = createPanesForLayout(layout, state.tabs, state.activeTabId)
      set({
        splitLayout: layout,
        splitPanes: next.panes,
        activePaneId: next.activePaneId,
        activeTabId: next.activeTabId
      })
    },

    setActivePane: (paneId) => {
      const state = get()
      const pane = state.splitPanes.find((candidate) => candidate.id === paneId)
      if (!pane) return
      set({
        activePaneId: paneId,
        activeTabId: pane.activeTabId
      })
    },

    setEditorSplitState: (splitState) => {
      const state = get()
      if (!splitState) {
        const next = createPanesForLayout('single', state.tabs, state.activeTabId)
        set({
          splitLayout: 'single',
          splitPanes: next.panes,
          activePaneId: next.activePaneId,
          activeTabId: next.activeTabId
        })
        return
      }

      const validTabIds = new Set(state.tabs.filter((tab) => !tab.isPopup).map((tab) => tab.id))
      const paneCount = paneCountForLayout(splitState.layout) ?? 1
      const usedPaneIds = new Set<string>()
      const panes: EditorSplitPane[] = splitState.panes.slice(0, paneCount).map((pane, index) => {
        const tabIds = pane.tabIds.filter((tabId) => validTabIds.has(tabId))
        let id =
          typeof pane.id === 'string' && pane.id && !usedPaneIds.has(pane.id)
            ? pane.id
            : createPaneId(index)
        while (usedPaneIds.has(id)) id += '-restored'
        usedPaneIds.add(id)
        return {
          id,
          tabIds,
          activeTabId:
            pane.activeTabId && tabIds.includes(pane.activeTabId)
              ? pane.activeTabId
              : (tabIds[0] ?? null)
        }
      })

      while (panes.length < paneCount) {
        panes.push({ id: createPaneId(panes.length), tabIds: [], activeTabId: null })
      }

      const usedTabIds = new Set(panes.flatMap((pane) => pane.tabIds))
      const unusedTabIds =
        'id' in splitState ? [] : [...validTabIds].filter((tabId) => !usedTabIds.has(tabId))
      for (const [index, tabId] of unusedTabIds.entries()) {
        panes[index % panes.length].tabIds.push(tabId)
      }
      for (const pane of panes) {
        if (!pane.activeTabId) pane.activeTabId = pane.tabIds[0] ?? null
      }

      const activePaneExists = panes.some((pane) => pane.id === splitState.activePaneId)
      const activePaneId = activePaneExists ? splitState.activePaneId : panes[0].id
      const activeTabId = panes.find((pane) => pane.id === activePaneId)?.activeTabId ?? null

      set({
        splitLayout: splitState.layout,
        splitSizes: validSplitSizes(splitState.sizes),
        splitPanes: panes,
        activePaneId,
        activeTabId
      })
    },

    closeAllTabs: (options) => {
      const csvIds = get()
        .tabs.filter((tab) => hasCsvSession(tab.id))
        .map((tab) => tab.id)
      if (csvIds.length) {
        void (async () => {
          for (const id of csvIds) if (!(await closeCsv(id))) return
          get().closeAllTabs(options)
        })()
        return
      }
      const state = get()
      const preserveInHistory = options?.preserveInHistory ?? false
      const closedTabs = state.tabs.map((tab) => ({
        tab,
        scrollTop: state.scrollPositionsByTabId[tab.id] ?? 0
      }))

      set({
        tabs: [],
        viewGroups: [],
        activeViewGroupId: 'view-main',
        splitSizes: {},
        tabGroups: [],
        splitLayout: 'single',
        splitPanes: [{ id: MAIN_PANE_ID, tabIds: [], activeTabId: null }],
        activePaneId: MAIN_PANE_ID,
        activeTabId: null,
        scrollPositionsByTabId: {},
        previewScalesByTabId: {},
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
      const payload: TabOpenPayload = { ...tab, frontmatter: { ...tab.frontmatter } }

      const wasOpen = get().tabs.some((candidate) => candidate.id === tab.id)
      get().openTab(tab.id, tab.name, tab.parentName, payload, false)
      if (!wasOpen && isEditableMarkdownTab(tab)) {
        // A tab closed with unsaved edits comes back with those edits still
        // unsaved, so autosave picks them up instead of treating them as disk.
        set((current) => ({
          tabs: current.tabs.map((candidate) =>
            candidate.id === tab.id
              ? {
                  ...candidate,
                  savedBodyContent: tab.savedBodyContent,
                  diskNormalizedBody: tab.diskNormalizedBody,
                  frontmatter: { ...candidate.frontmatter, savedRaw: tab.frontmatter.savedRaw }
                }
              : candidate
          )
        }))
      }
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
      return state.tabs.filter((t) => isPathAtOrUnder(t.id, pathPrefix))
    },

    getSessionSnapshot: () => {
      const state = get()
      const current = {
        id: state.activeViewGroupId,
        title:
          state.viewGroups.find((group) => group.id === state.activeViewGroupId)?.title ??
          `View ${state.viewGroups.length + 1}`,
        layout: state.splitLayout,
        panes: state.splitPanes,
        activePaneId: state.activePaneId,
        sizes: state.splitSizes
      }
      return {
        activeTabId: state.activeTabId,
        viewGroups: [...state.viewGroups.filter((group) => group.id !== current.id), current],
        activeViewGroupId: state.activeViewGroupId,
        tabGroups: pruneTabGroups(
          state.tabGroups,
          new Set(state.tabs.filter((t) => !t.isPopup).map((t) => t.id))
        ),
        editorSplit: {
          layout: state.splitLayout,
          activePaneId: state.activePaneId,
          panes: state.splitPanes,
          sizes: state.splitSizes
        },
        tabs: state.tabs
          .filter((t) => !t.isPopup)
          // Folds live in .maek/editor-state.json, not in the tab session.
          .map((t) => ({
            id: t.id,
            name: t.name,
            parentName: t.parentName,
            isEphemeral: t.isEphemeral,
            viewKind: t.viewKind
          }))
      }
    }
  }))
)

// Selector hooks for optimized re-renders
export const useTabs = (): TabItem[] => useTabStore((s) => s.tabs)
export const useTabGroups = (): TabGroup[] => useTabStore((s) => s.tabGroups)
export const useSplitLayout = (): EditorSplitLayout => useTabStore((s) => s.splitLayout)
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

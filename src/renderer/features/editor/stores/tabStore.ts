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
  TabSession,
  PersistedLayoutNode,
  PersistedViewGroup,
  PersistedTab,
  PersistedTabGroup
} from '@shared/types'
import {
  insertPane,
  matchPreset,
  MAX_SPLIT_PANES,
  paneOrder,
  presetPaneCount,
  presetTree,
  setSizes,
  splitPaneInto
} from '@shared/layoutTree'
import { useHeadingCollapseStore } from './headingCollapseStore'
import {
  assessEditableContent,
  isEditableMarkdownTab,
  isTabDirty,
  validateFrontmatterYaml
} from '../utils/frontmatter'
import { useRecentFilesStore } from '../../search/stores/recentFilesStore'
import { reconcileViewState } from '../utils/viewState'
import { changeViewLayout } from '../utils/viewGroups'
import { flushEditBuffers, hasPendingEdits } from '../services/editBuffers'

interface ClosedTabSnapshot {
  tab: TabItem
  scrollTop: number
}

interface CloseTabOptions {
  preserveInHistory?: boolean
}

export interface TabState {
  tabs: TabItem[]
  popupSessionRefs: Record<string, number>
  retainPopupSession: (sessionId: string) => void
  releasePopupSession: (sessionId: string) => void
  applyDocumentUpdate: (update: (state: TabState) => Partial<Pick<TabState, 'tabs'>>) => void
  tabGroups: TabGroup[]
  /** The active view's preset name, or null for a shape built by hand. */
  readonly splitLayout: EditorSplitLayout | null
  readonly splitTree: PersistedLayoutNode
  readonly splitPanes: EditorSplitPane[]
  readonly activePaneId: string
  readonly activeTabId: string | null
  scrollPositionsByTabId: Record<string, number>
  previewScalesByTabId: Record<string, number>
  recentlyClosedTabs: ClosedTabSnapshot[]
  recentlyClosedViews: { view: PersistedViewGroup; documents: TabItem[]; index: number }[]

  viewGroups: PersistedViewGroup[]
  activeViewGroupId: string
  /** Apply a drop in one transaction: panes, tree, focus, a new document and a moved-out tab. */
  commitPaneDrop: (
    expected: PersistedViewGroup,
    change: {
      panes: PersistedViewGroup['panes']
      tree: PersistedLayoutNode
      activePaneId: string
      document?: TabItem
      removeViewId?: string
    }
  ) => boolean
  /** Turn a split into single tabs, in pane order; the active note keeps the view ID. */
  separateView: (viewId: string) => void
  /** Move one pane's note out to a single tab right of the split. */
  /** Splits one pane of the active view into a preset shape; new slots start empty. */
  splitPaneInto: (paneId: string, preset: Exclude<EditorSplitLayout, 'single'>) => void
  /** Adds an empty pane right of this one and returns its ID, or null at the pane cap. */
  openPaneToSide: (paneId: string) => string | null
  /** Moves a pane's document into its own single tab; defaults to the active view. */
  separatePane: (paneId: string, viewId?: string) => void
  createSplitView: (layout: EditorSplitLayout) => void
  openPayloadInPane: (
    viewId: string,
    paneId: string,
    id: string,
    name: string,
    parentName: string,
    payload: TabOpenPayload
  ) => void
  openAsSingle: (documentId: string) => void
  openInPane: (paneId: string, documentId: string) => void
  activateViewGroup: (id: string) => void
  closeViewGroup: (id: string) => void
  restoreSession: (session: TabSession, documents: TabItem[]) => void
  updateSplitSizes: (splitId: string, sizes: number[]) => void

  // Actions
  openTab: (
    id: string,
    name: string,
    parentName: string,
    payload: TabOpenPayload,
    isEphemeral: boolean,
    activate?: boolean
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
  closeAllTabs: (options?: CloseTabOptions) => void
  reopenLastClosedTab: (documents?: TabItem[]) => boolean
  getTabsUnderPath: (pathPrefix: string) => TabItem[]
  getSessionSnapshot: () => {
    tabs: PersistedTab[]
    tabGroups: PersistedTabGroup[]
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
  subscribeWithSelector((rawSet, get) => {
    const set = (update: Partial<TabState> | ((state: TabState) => Partial<TabState>)): void => {
      rawSet((state) =>
        reconcileViewState(state, typeof update === 'function' ? update(state) : update)
      )
    }
    let viewChangeSequence = 0
    const deferPendingViewChange = (action: () => void): boolean => {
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
    return {
      tabs: [],
      popupSessionRefs: {},
      applyDocumentUpdate: (update) => set(update),
      retainPopupSession: (id) =>
        set((state) => ({
          popupSessionRefs: {
            ...state.popupSessionRefs,
            [id]: (state.popupSessionRefs[id] ?? 0) + 1
          }
        })),
      releasePopupSession: (id) => {
        const state = get()
        const refs = {
          ...state.popupSessionRefs,
          [id]: Math.max(0, (state.popupSessionRefs[id] ?? 0) - 1)
        }
        const referenced = new Set(
          state.viewGroups.flatMap((view) => view.panes.flatMap((pane) => pane.tabIds))
        )
        set({
          popupSessionRefs: refs,
          tabs: state.tabs.filter(
            (tab) =>
              tab.sessionId !== id ||
              refs[id] > 0 ||
              referenced.has(tab.id) ||
              isTabDirty(tab) ||
              hasPendingEdits(id)
          )
        })
      },
      viewGroups: [],
      activeViewGroupId: 'view-main',
      commitPaneDrop: (expected, { panes, tree, activePaneId, document, removeViewId }) => {
        const state = get()
        if (
          state.activeViewGroupId !== expected.id ||
          removeViewId === expected.id ||
          state.viewGroups.find((view) => view.id === expected.id) !== expected ||
          state.tabs.some(
            (tab) =>
              (expected.panes.some((pane) => pane.activeTabId === tab.id) ||
                document?.id === tab.id) &&
              hasPendingEdits(tab.sessionId)
          )
        )
          return false
        // A tab moved into the split is not closed: no history entry, no reload.
        set({
          tabs:
            document && !state.tabs.some((tab) => tab.id === document.id)
              ? [...state.tabs, document]
              : state.tabs,
          viewGroups: state.viewGroups.flatMap((view) =>
            view === expected
              ? [{ ...view, panes, tree, activePaneId }]
              : view.id === removeViewId
                ? []
                : [view]
          )
        })
        return true
      },
      separateView: (viewId) => {
        if (deferPendingViewChange(() => get().separateView(viewId))) return
        const state = get()
        const view = state.viewGroups.find((item) => item.id === viewId)
        if (!view || view.panes.length < 2) return
        const order = paneOrder(view.tree)
        const occupied = order.flatMap((id) => {
          const pane = view.panes.find((item) => item.id === id)
          return pane?.activeTabId ? [pane] : []
        })
        const kept = occupied.find((pane) => pane.id === view.activePaneId) ?? occupied[0]
        if (!kept) return
        const keptIndex = occupied.indexOf(kept)
        const single = (pane: (typeof occupied)[number]): PersistedViewGroup[] =>
          state.viewGroups.some(
            (item) => item.panes.length === 1 && item.panes[0].activeTabId === pane.activeTabId
          )
            ? []
            : [
                {
                  id: `view-${crypto.randomUUID()}`,
                  title: '',
                  panes: [{ ...pane, tabIds: [pane.activeTabId!] }],
                  activePaneId: pane.id,
                  tree: { type: 'pane', paneId: pane.id }
                }
              ]
        const before = occupied.slice(0, keptIndex).flatMap(single)
        const after = occupied.slice(keptIndex + 1).flatMap(single)
        const replacement: PersistedViewGroup = {
          ...view,
          panes: [kept],
          activePaneId: kept.id,
          tree: { type: 'pane', paneId: kept.id }
        }
        set({
          viewGroups: state.viewGroups.flatMap((item) =>
            item.id === viewId ? [...before, replacement, ...after] : [item]
          ),
          tabGroups: state.tabGroups.map((group) =>
            group.tabIds.includes(viewId)
              ? {
                  ...group,
                  tabIds: group.tabIds.flatMap((id) =>
                    id === viewId
                      ? [...before.map((item) => item.id), id, ...after.map((item) => item.id)]
                      : [id]
                  )
                }
              : group
          ),
          activeViewGroupId: viewId
        })
      },
      splitPaneInto: (paneId, preset) => {
        if (deferPendingViewChange(() => get().splitPaneInto(paneId, preset))) return
        const state = get()
        const view = state.viewGroups.find((item) => item.id === state.activeViewGroupId)
        if (!view || !view.panes.some((pane) => pane.id === paneId)) return
        const newIds = Array.from(
          { length: presetPaneCount(preset) - 1 },
          () => `pane-${crypto.randomUUID()}`
        )
        const tree = splitPaneInto(view.tree, paneId, preset, newIds)
        if (tree === view.tree) return
        set({
          viewGroups: state.viewGroups.map((item) =>
            item.id === view.id
              ? {
                  ...item,
                  tree,
                  panes: [
                    ...item.panes,
                    ...newIds.map((id) => ({ id, tabIds: [], activeTabId: null }))
                  ],
                  activePaneId: paneId
                }
              : item
          )
        })
      },
      openPaneToSide: (paneId) => {
        const state = get()
        const view = state.viewGroups.find((item) => item.id === state.activeViewGroupId)
        if (!view || !view.panes.some((pane) => pane.id === paneId)) return null
        if (view.panes.length >= MAX_SPLIT_PANES) return null
        // The ID is fixed up front so the caller can target the pane even when
        // pending edits delay the layout change.
        const id = `pane-${crypto.randomUUID()}`
        const apply = (): void => {
          const current = get()
          const target = current.viewGroups.find((item) => item.id === view.id)
          if (!target || target.panes.length >= MAX_SPLIT_PANES) return
          const tree = insertPane(target.tree, paneId, 'right', id)
          if (tree === target.tree) return
          set({
            viewGroups: current.viewGroups.map((item) =>
              item.id === target.id
                ? {
                    ...item,
                    tree,
                    panes: [...item.panes, { id, tabIds: [], activeTabId: null }],
                    activePaneId: paneId
                  }
                : item
            )
          })
        }
        if (!deferPendingViewChange(apply)) apply()
        return id
      },
      separatePane: (paneId, viewId) => {
        if (deferPendingViewChange(() => get().separatePane(paneId, viewId))) return
        const state = get()
        const view = state.viewGroups.find(
          (item) => item.id === (viewId ?? state.activeViewGroupId)
        )
        const pane = view?.panes.find((item) => item.id === paneId)
        if (!view || !pane || view.panes.length < 2) return
        const documentId = pane.activeTabId
        const remaining = view.panes.filter((item) => item.id !== paneId)
        if (!remaining.some((item) => item.activeTabId)) return
        const tabGroup = state.tabGroups.find((group) => group.tabIds.includes(view.id))
        const existing = state.viewGroups.find(
          (item) => item.panes.length === 1 && item.panes[0].activeTabId === documentId
        )
        let detached: PersistedViewGroup | undefined
        if (existing && tabGroup && !tabGroup.tabIds.includes(existing.id)) {
          // Each document can have only one single tab. Move that tab into this group.
          detached = existing
        } else if (documentId && !existing) {
          const paneIdForSingle = `pane-${crypto.randomUUID()}`
          detached = {
            id: `view-${crypto.randomUUID()}`,
            title: '',
            panes: [{ id: paneIdForSingle, tabIds: [documentId], activeTabId: documentId }],
            activePaneId: paneIdForSingle,
            tree: { type: 'pane', paneId: paneIdForSingle }
          }
        }
        const detachedId = detached?.id
        set({
          viewGroups: state.viewGroups.flatMap((item) =>
            item.id === view.id
              ? [
                  {
                    ...item,
                    panes: remaining,
                    activePaneId:
                      item.activePaneId === paneId
                        ? (remaining.find((candidate) => candidate.activeTabId)?.id ??
                          remaining[0].id)
                        : item.activePaneId
                  },
                  ...(detached ? [detached] : [])
                ]
              : item.id === detachedId
                ? []
                : [item]
          ),
          tabGroups:
            tabGroup && detachedId
              ? removeTabIdsFromGroups(state.tabGroups, new Set([detachedId])).map((group) =>
                  group.id === tabGroup.id
                    ? { ...group, tabIds: [...group.tabIds, detachedId] }
                    : group
                )
              : state.tabGroups
        })
      },
      createSplitView: (layout) => {
        if (deferPendingViewChange(() => get().createSplitView(layout))) return
        const state = get()
        if (!state.activeTabId) return
        const id = `view-${crypto.randomUUID()}`
        const paneId = `pane-${crypto.randomUUID()}`
        set({
          viewGroups: [
            ...state.viewGroups,
            {
              id,
              title: '',
              panes: [{ id: paneId, tabIds: [state.activeTabId], activeTabId: state.activeTabId }],
              activePaneId: paneId,
              tree: { type: 'pane', paneId }
            }
          ],
          activeViewGroupId: id
        })
        get().setSplitLayout(layout)
      },
      openPayloadInPane: (viewId, paneId, id, name, parentName, payload) => {
        if (
          deferPendingViewChange(() =>
            get().openPayloadInPane(viewId, paneId, id, name, parentName, payload)
          )
        )
          return
        const state = get()
        const target = state.viewGroups.find((view) => view.id === viewId)
        if (!target?.panes.some((pane) => pane.id === paneId)) return
        const existing = state.tabs.find((tab) => pathKey(tab.id) === pathKey(id))
        const documentId = existing?.id ?? id
        const already = target.panes.find((pane) => pane.activeTabId === documentId)
        const tab: TabItem = existing ?? {
          ...payload,
          id,
          name,
          parentName,
          sessionId: createTabSessionId(),
          savedBodyContent: payload.bodyContent,
          previewNonce: 0,
          isEphemeral: false,
          diskNormalizedBody: ''
        }
        set({
          tabs: existing ? state.tabs : [...state.tabs, tab],
          viewGroups: state.viewGroups.map((view) =>
            view.id !== viewId
              ? view
              : {
                  ...view,
                  activePaneId: already?.id ?? paneId,
                  panes: already
                    ? view.panes
                    : view.panes.map((pane) =>
                        pane.id === paneId
                          ? { ...pane, tabIds: [documentId], activeTabId: documentId }
                          : pane
                      )
                }
          )
        })
      },
      openAsSingle: (documentId) => {
        if (deferPendingViewChange(() => get().openAsSingle(documentId))) return
        const state = get()
        const single = state.viewGroups.find(
          (view) => view.panes.length === 1 && view.panes[0].activeTabId === documentId
        )
        if (single) {
          state.activateViewGroup(single.id)
          return
        }
        if (!state.tabs.some((tab) => tab.id === documentId)) return
        const id = `view-${crypto.randomUUID()}`
        const paneId = `pane-${crypto.randomUUID()}`
        const views = [...state.viewGroups]
        views.splice(views.findIndex((view) => view.id === state.activeViewGroupId) + 1, 0, {
          id,
          title: '',
          panes: [{ id: paneId, tabIds: [documentId], activeTabId: documentId }],
          activePaneId: paneId,
          tree: { type: 'pane', paneId }
        })
        set({ viewGroups: views, activeViewGroupId: id })
      },
      openInPane: (paneId, documentId) => {
        if (deferPendingViewChange(() => get().openInPane(paneId, documentId))) return
        const state = get()
        const existing = state.splitPanes.find((pane) => pane.activeTabId === documentId)
        if (existing) {
          get().setActivePane(existing.id)
          return
        }
        if (!state.tabs.some((tab) => tab.id === documentId)) return
        set({
          splitPanes: state.splitPanes.map((pane) =>
            pane.id === paneId ? { ...pane, tabIds: [documentId], activeTabId: documentId } : pane
          ),
          activePaneId: paneId,
          activeTabId: documentId
        })
      },
      activateViewGroup: (id) => {
        if (deferPendingViewChange(() => get().activateViewGroup(id))) return
        if (!get().viewGroups.some((group) => group.id === id)) return
        set({
          activeViewGroupId: id,
          tabGroups: get().tabGroups.map((group) =>
            group.tabIds.includes(id) && group.collapsed ? { ...group, collapsed: false } : group
          )
        })
      },
      closeViewGroup: (id) => {
        const state = get()
        const index = state.viewGroups.findIndex((group) => group.id === id)
        const remaining = state.viewGroups.filter((group) => group.id !== id)
        const referenced = new Set(
          remaining.flatMap((group) => group.panes.flatMap((pane) => pane.tabIds))
        )
        const closing = new Set(
          state.viewGroups.find((group) => group.id === id)?.panes.flatMap((pane) => pane.tabIds) ??
            []
        )
        const view = state.viewGroups[index]
        set({
          recentlyClosedViews: view
            ? [
                ...state.recentlyClosedViews,
                { view, documents: state.tabs.filter((tab) => closing.has(tab.id)), index }
              ].slice(-20)
            : state.recentlyClosedViews,
          tabs: state.tabs.filter(
            (tab) =>
              tab.isPopup ||
              (state.popupSessionRefs[tab.sessionId] ?? 0) > 0 ||
              !closing.has(tab.id) ||
              referenced.has(tab.id)
          ),
          viewGroups: remaining,
          activeViewGroupId:
            state.activeViewGroupId === id
              ? (remaining[Math.min(index, remaining.length - 1)]?.id ?? '')
              : state.activeViewGroupId
        })
      },
      restoreSession: (session, documents) => {
        set({
          tabs: documents,
          viewGroups: session.viewGroups ?? [],
          activeViewGroupId: session.activeViewGroupId ?? '',
          tabGroups: session.tabGroups ?? []
        })
      },
      updateSplitSizes: (splitId, sizes) => {
        const state = get()
        const view = state.viewGroups.find((item) => item.id === state.activeViewGroupId)
        if (!view) return
        const tree = setSizes(view.tree, splitId, sizes)
        if (tree === view.tree) return
        set({
          viewGroups: state.viewGroups.map((item) => (item === view ? { ...item, tree } : item))
        })
      },
      tabGroups: [],
      splitLayout: 'single',
      splitTree: { type: 'pane', paneId: MAIN_PANE_ID },
      splitPanes: [{ id: MAIN_PANE_ID, tabIds: [], activeTabId: null }],
      activePaneId: MAIN_PANE_ID,
      activeTabId: null,
      scrollPositionsByTabId: {},
      previewScalesByTabId: {},
      recentlyClosedTabs: [],
      recentlyClosedViews: [],

      openTab: (id, name, parentName, payload, isEphemeral, activate = true) => {
        if (
          deferPendingViewChange(() =>
            get().openTab(id, name, parentName, payload, isEphemeral, activate)
          )
        )
          return
        const state = get()

        useRecentFilesStore.getState().recordOpen(id)

        // Already open -> show it in the currently focused pane.
        const existingIndex = state.tabs.findIndex((t) => pathKey(t.id) === pathKey(id))
        if (existingIndex !== -1) id = state.tabs[existingIndex].id
        if (existingIndex !== -1) {
          if (state.tabs[existingIndex].isPopup)
            set({
              tabs: state.tabs.map((tab) => (tab.id === id ? { ...tab, isPopup: false } : tab))
            })
          if (
            activate &&
            !get().viewGroups.some((view) => view.panes.some((pane) => pane.activeTabId === id))
          )
            get().openAsSingle(id)
          if (!isEphemeral) get().pinTab(id)
          if (activate) get().setActiveTab(id)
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

        const ephemeral = isEphemeral
          ? state.tabs.find((tab) => tab.isEphemeral && !tab.isPopup)
          : undefined
        if (ephemeral) {
          const references = state.viewGroups.filter((view) =>
            view.panes.some((pane) => pane.activeTabId === ephemeral.id)
          )
          if (
            references.length === 1 &&
            references[0].panes.length === 1 &&
            !isTabDirty(ephemeral) &&
            !hasPendingEdits(ephemeral.sessionId) &&
            !hasCsvSession(ephemeral.id)
          ) {
            const replacement = references[0]
            set({
              tabs: state.tabs.map((tab) => (tab.id === ephemeral.id ? newTab : tab)),
              viewGroups: state.viewGroups.map((view) =>
                view.id === replacement.id
                  ? {
                      ...view,
                      panes: view.panes.map((pane) => ({ ...pane, tabIds: [id], activeTabId: id }))
                    }
                  : view
              ),
              activeViewGroupId: activate ? replacement.id : state.activeViewGroupId
            })
            return
          }
          get().pinTab(ephemeral.id)
        }
        set({ tabs: [...get().tabs, newTab], ...(activate ? { activeTabId: id } : {}) })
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
        if (deferPendingViewChange(() => get().setActiveTab(id))) return
        const state = get()
        const contains = (group: PersistedViewGroup): boolean =>
          group.panes.some((pane) => pane.activeTabId === id)
        const target =
          state.viewGroups.find(
            (group) => group.id === state.activeViewGroupId && contains(group)
          ) ??
          state.viewGroups.find((group) => group.panes.length === 1 && contains(group)) ??
          state.viewGroups.find(contains)
        if (target)
          set({
            activeViewGroupId: target.id,
            viewGroups: state.viewGroups.map((group) =>
              group.id === target.id
                ? {
                    ...group,
                    activePaneId: group.panes.find((pane) => pane.activeTabId === id)!.id
                  }
                : group
            )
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
            const newParentName =
              parentSlash === -1 ? parentPath : parentPath.slice(parentSlash + 1)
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
          fromIndex >= state.viewGroups.length ||
          toIndex < 0 ||
          toIndex >= state.viewGroups.length ||
          fromIndex === toIndex
        ) {
          return
        }

        const newTabs = [...state.viewGroups]
        const [moved] = newTabs.splice(fromIndex, 1)
        newTabs.splice(toIndex, 0, moved)
        set({ viewGroups: newTabs })
      },

      createTabGroup: (tabIds) => {
        const state = get()
        const validIds = Array.from(
          new Set(tabIds.filter((tabId) => state.viewGroups.some((tab) => tab.id === tabId)))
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
        if (!state.viewGroups.some((tab) => tab.id === tabId)) return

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
        const tab = state.viewGroups.find((candidate) => candidate.id === tabId)
        if (!tab || false) return

        const visibleIds = state.viewGroups.map((view) => view.id)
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
          viewGroups: nextVisibleIds.flatMap((id) =>
            state.viewGroups.filter((view) => view.id === id)
          ),
          tabGroups: orderGroupsByVisiblePosition(withoutGroups, nextVisibleIds)
        })
      },

      moveTabToGroupAtIndex: (tabId, groupId, index) => {
        const state = get()
        const tab = state.viewGroups.find((candidate) => candidate.id === tabId)
        if (!tab || false) return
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
          new Set(state.viewGroups.map((candidate) => candidate.id))
        )
        const visibleIds = state.viewGroups.map((view) => view.id)
        const nextVisibleIds = flattenVisibleIdsByGroups(
          visibleIds.filter((id) => id !== tabId),
          prunedGroups,
          visibleIds
        )

        set({
          viewGroups: nextVisibleIds.flatMap((id) =>
            state.viewGroups.filter((view) => view.id === id)
          ),
          tabGroups: orderGroupsByVisiblePosition(prunedGroups, nextVisibleIds)
        })
      },

      moveGroupToBarPosition: (groupId, position) => {
        const state = get()
        const group = state.tabGroups.find((candidate) => candidate.id === groupId)
        if (!group) return

        const visibleIds = state.viewGroups.map((view) => view.id)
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
          viewGroups: nextVisibleIds.flatMap((id) =>
            state.viewGroups.filter((view) => view.id === id)
          ),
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
        const validTabIds = new Set(get().viewGroups.map((tab) => tab.id))
        set({
          tabGroups: pruneTabGroups(
            groups.map((group) => ({ ...group })),
            validTabIds
          )
        })
      },

      setSplitLayout: (layout) => {
        if (deferPendingViewChange(() => get().setSplitLayout(layout))) return
        const state = get()
        const current = state.viewGroups.find((view) => view.id === state.activeViewGroupId)
        const documentId = current?.panes.find((pane) => pane.activeTabId)?.activeTabId
        if (!current || !documentId) return
        if (matchPreset(current.tree) === layout) return
        const ordered = paneOrder(current.tree).flatMap((id) =>
          current.panes.filter((pane) => pane.id === id)
        )
        const source =
          current.panes.length === 1
            ? {
                id: current.id,
                kind: 'single' as const,
                pane: { id: current.panes[0].id, documentId }
              }
            : {
                id: current.id,
                kind: 'split' as const,
                layout: null,
                activePaneId: current.activePaneId,
                panes: ordered.map((pane) => ({ id: pane.id, documentId: pane.activeTabId }))
              }
        const result = changeViewLayout(source, layout, () => `pane-${crypto.randomUUID()}`).view
        const panes = result.kind === 'single' ? [result.pane] : result.panes
        // A preset is a shortcut that rebuilds the tree evenly from the pane order.
        set({
          viewGroups: state.viewGroups.map((view) =>
            view.id !== current.id
              ? view
              : {
                  ...view,
                  tree: presetTree(
                    layout,
                    panes.map((pane) => pane.id)
                  ),
                  panes: panes.map((pane) => ({
                    id: pane.id,
                    tabIds: pane.documentId ? [pane.documentId] : [],
                    activeTabId: pane.documentId
                  })),
                  activePaneId: result.kind === 'single' ? result.pane.id : result.activePaneId
                }
          )
        })
      },

      setActivePane: (paneId) => {
        if (deferPendingViewChange(() => get().setActivePane(paneId))) return
        const state = get()
        const pane = state.splitPanes.find((candidate) => candidate.id === paneId)
        if (!pane) return
        set({
          activePaneId: paneId,
          activeTabId: pane.activeTabId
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
          popupSessionRefs: {},
          recentlyClosedViews: preserveInHistory ? state.recentlyClosedViews : [],
          viewGroups: [],
          activeViewGroupId: 'view-main',
          tabGroups: [],
          splitLayout: 'single',
          splitTree: { type: 'pane', paneId: MAIN_PANE_ID },
          splitPanes: [{ id: MAIN_PANE_ID, tabIds: [], activeTabId: null }],
          activePaneId: MAIN_PANE_ID,
          activeTabId: null,
          scrollPositionsByTabId: {},
          previewScalesByTabId: {},
          recentlyClosedTabs: preserveInHistory
            ? buildRecentlyClosedTabs(state.recentlyClosedTabs, closedTabs)
            : []
        })
      },

      reopenLastClosedTab: (documents) => {
        const current = get()
        const last = current.recentlyClosedViews.at(-1)
        if (last) {
          const views = [...current.viewGroups]
          const restoredDocuments = documents ?? last.documents
          const view = {
            ...last.view,
            panes: last.view.panes.map((pane) => {
              const snapshot = last.documents.find((tab) => tab.id === pane.activeTabId)
              const currentDocument = current.tabs.find(
                (tab) => tab.sessionId === snapshot?.sessionId
              )
              const id = currentDocument?.id ?? pane.activeTabId
              return { ...pane, tabIds: id ? [id] : [], activeTabId: id }
            })
          }
          views.splice(last.index, 0, view)
          set({
            tabs: [
              ...current.tabs,
              ...restoredDocuments.filter(
                (tab) =>
                  !current.tabs.some(
                    (open) =>
                      open.sessionId === tab.sessionId || pathKey(open.id) === pathKey(tab.id)
                  )
              )
            ],
            viewGroups: views,
            activeViewGroupId: last.view.id,
            recentlyClosedViews: current.recentlyClosedViews.slice(0, -1)
          })
          return true
        }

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
        return {
          viewGroups: state.viewGroups,
          activeViewGroupId: state.activeViewGroupId,
          tabGroups: pruneTabGroups(
            state.tabGroups,
            new Set(state.viewGroups.map((view) => view.id))
          ),
          tabs: state.tabs
            .filter(
              (t) =>
                !t.isPopup &&
                state.viewGroups.some((view) =>
                  view.panes.some((pane) => pane.activeTabId === t.id)
                )
            )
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

// Open documents: opening, focusing, closing, and reopening them.

import { pathKey } from '@shared/pathKey'
import { closeCsv, hasCsvSession } from '@renderer/features/spreadsheet'
import type { EditorSplitPane, TabItem, TabOpenPayload } from '../../types'
import type { PersistedViewGroup } from '@shared/types'
import { isEditableMarkdownTab, isTabDirty } from '../../utils/frontmatter'
import { useRecentFilesStore } from '../../../search/stores/recentFilesStore'
import { hasPendingEdits } from '../../services/editBuffers'
import { createTabSessionId, MAIN_PANE_ID, removeTabIdsFromGroups } from './helpers'
import type { TabStoreContext, ClosedTabSnapshot, DocumentsSlice } from './types'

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

export const createDocumentsSlice = ({
  get,
  set,
  deferPendingViewChange
}: TabStoreContext): DocumentsSlice => ({
  tabs: [],
  activeTabId: null,
  popupSessionRefs: {},
  recentlyClosedTabs: [],
  recentlyClosedViews: [],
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

  setActiveTab: (id) => {
    if (deferPendingViewChange(() => get().setActiveTab(id))) return
    const state = get()
    const contains = (group: PersistedViewGroup): boolean =>
      group.panes.some((pane) => pane.activeTabId === id)
    const target =
      state.viewGroups.find((group) => group.id === state.activeViewGroupId && contains(group)) ??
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

  closeTab: (id, options) => {
    if (!hasCsvSession(id) && !get().tabs.some((tab) => tab.id === id)) return
    get().closeTabs([id], { preserveInHistory: options?.preserveInHistory ?? true })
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
          const currentDocument = current.tabs.find((tab) => tab.sessionId === snapshot?.sessionId)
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
                (open) => open.sessionId === tab.sessionId || pathKey(open.id) === pathKey(tab.id)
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
  }
})

// Views and their panes. A view is one tab in the bar and shows one document or a split.

import { pathKey } from '@shared/pathKey'
import type { TabItem } from '../../types'
import type { PersistedViewGroup } from '@shared/types'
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
import { changeViewLayout } from '../../utils/viewGroups'
import { hasPendingEdits } from '../../services/editBuffers'
import { createTabSessionId, MAIN_PANE_ID, removeTabIdsFromGroups } from './helpers'
import type { TabStoreContext, ViewsSlice } from './types'

export const createViewsSlice = ({
  get,
  set,
  deferPendingViewChange
}: TabStoreContext): ViewsSlice => ({
  viewGroups: [],
  activeViewGroupId: 'view-main',
  splitLayout: 'single',
  splitTree: { type: 'pane', paneId: MAIN_PANE_ID },
  splitPanes: [{ id: MAIN_PANE_ID, tabIds: [], activeTabId: null }],
  activePaneId: MAIN_PANE_ID,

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
      state.viewGroups.find((group) => group.id === id)?.panes.flatMap((pane) => pane.tabIds) ?? []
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

  separatePane: (paneId, viewId) => {
    if (deferPendingViewChange(() => get().separatePane(paneId, viewId))) return
    const state = get()
    const view = state.viewGroups.find((item) => item.id === (viewId ?? state.activeViewGroupId))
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
                    ? (remaining.find((candidate) => candidate.activeTabId)?.id ?? remaining[0].id)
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
              group.id === tabGroup.id ? { ...group, tabIds: [...group.tabIds, detachedId] } : group
            )
          : state.tabGroups
    })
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

  commitPaneDrop: (expected, { panes, tree, activePaneId, document, removeViewId }) => {
    const state = get()
    if (
      state.activeViewGroupId !== expected.id ||
      removeViewId === expected.id ||
      state.viewGroups.find((view) => view.id === expected.id) !== expected ||
      state.tabs.some(
        (tab) =>
          (expected.panes.some((pane) => pane.activeTabId === tab.id) || document?.id === tab.id) &&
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
  }
})

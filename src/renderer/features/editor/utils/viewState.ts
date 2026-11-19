import type { PersistedViewGroup } from '@shared/types'
import type { TabState } from '../stores/tabStore'

/** Legacy pane selectors are projections, installed in the same transaction as their owning view. */
export function reconcileViewState(state: TabState, update: Partial<TabState>): TabState {
  if (update === state) return state
  const next = { ...state, ...update }
  const membershipChanged =
    update.tabs &&
    (update.tabs.length !== state.tabs.length ||
      update.tabs.some(
        (tab, index) =>
          tab.id !== state.tabs[index]?.id || tab.isPopup !== state.tabs[index]?.isPopup
      ))
  if (
    !membershipChanged &&
    !update.viewGroups &&
    update.activeViewGroupId === undefined &&
    update.activeTabId === undefined &&
    !update.splitPanes &&
    !update.splitLayout &&
    !update.activePaneId &&
    !update.splitSizes
  )
    return next
  let views = next.viewGroups
  const changedProjection =
    update.splitPanes !== undefined ||
    update.splitLayout !== undefined ||
    update.activePaneId !== undefined ||
    update.splitSizes !== undefined
  if (changedProjection && !update.viewGroups) {
    views = views.map((view) =>
      view.id === state.activeViewGroupId
        ? {
            ...view,
            layout: next.splitLayout,
            panes: next.splitPanes,
            activePaneId: next.activePaneId,
            sizes: next.splitSizes
          }
        : view
    )
  }
  const documents = new Set(next.tabs.filter((tab) => !tab.isPopup).map((tab) => tab.id))
  views = views.flatMap((view) => {
    const seen = new Set<string>()
    const panes = view.panes.map((pane) => {
      const id =
        pane.activeTabId && documents.has(pane.activeTabId) && !seen.has(pane.activeTabId)
          ? pane.activeTabId
          : null
      if (id) seen.add(id)
      return { ...pane, tabIds: id ? [id] : [], activeTabId: id }
    })
    if (!seen.size) return []
    const lostDocument = view.panes.some(
      (pane) => pane.activeTabId && !documents.has(pane.activeTabId)
    )
    const occupied = panes.filter((pane) => pane.activeTabId)
    if (lostDocument && occupied.length === 1)
      return [{ ...view, layout: 'single' as const, panes: occupied, activePaneId: occupied[0].id }]
    return [{ ...view, panes }]
  })
  const singles = new Map<string, string>()
  for (const view of views) {
    const id = view.layout === 'single' ? view.panes[0]?.activeTabId : null
    if (id && (!singles.has(id) || view.id === next.activeViewGroupId)) singles.set(id, view.id)
  }
  views = views.filter(
    (view) => view.layout !== 'single' || singles.get(view.panes[0]?.activeTabId ?? '') === view.id
  )
  const referenced = new Set(views.flatMap((view) => view.panes.flatMap((pane) => pane.tabIds)))
  let openedViewId: string | undefined
  for (const tab of next.tabs) {
    if (tab.isPopup || referenced.has(tab.id) || (next.popupSessionRefs[tab.sessionId] ?? 0) > 0)
      continue
    const id = `view-${crypto.randomUUID()}`
    const paneId = `pane-${crypto.randomUUID()}`
    const view: PersistedViewGroup = {
      id,
      title: '',
      layout: 'single',
      panes: [{ id: paneId, tabIds: [tab.id], activeTabId: tab.id }],
      activePaneId: paneId,
      sizes: {}
    }
    const at = views.findIndex((item) => item.id === next.activeViewGroupId)
    views.splice(at < 0 ? views.length : at + 1, 0, view)
    if (tab.id === update.activeTabId) openedViewId = id
  }
  const activeId = openedViewId ?? next.activeViewGroupId
  const active = views.find((view) => view.id === activeId) ?? views[0]
  const activePane =
    active?.panes.find((pane) => pane.id === active.activePaneId) ?? active?.panes[0]
  const splitDocuments = new Set(
    views
      .filter((view) => view.layout !== 'single')
      .flatMap((view) => view.panes.flatMap((pane) => pane.tabIds))
  )
  const paneKeys = new Set<string>()
  for (const view of views)
    for (const pane of view.panes) {
      const tab = next.tabs.find((item) => item.id === pane.activeTabId)
      if (tab) paneKeys.add(`${tab.sessionId}:${pane.id}`)
    }
  for (const entry of next.recentlyClosedViews)
    for (const pane of entry.view.panes) {
      const tab = entry.documents.find((item) => item.id === pane.activeTabId)
      if (tab) paneKeys.add(`${tab.sessionId}:${pane.id}`)
    }
  const keepPosition = (key: string): boolean => paneKeys.has(key) || documents.has(key)
  return {
    ...next,
    scrollPositionsByTabId: Object.fromEntries(
      Object.entries(next.scrollPositionsByTabId).filter(([key]) => keepPosition(key))
    ),
    previewScalesByTabId: Object.fromEntries(
      Object.entries(next.previewScalesByTabId).filter(([key]) => keepPosition(key))
    ),
    tabGroups: next.tabGroups
      .map((group) => ({
        ...group,
        tabIds: views.filter((view) => group.tabIds.includes(view.id)).map((view) => view.id)
      }))
      .filter((group) => group.tabIds.length),
    viewGroups: views,
    activeViewGroupId: active?.id ?? '',
    tabs: next.tabs.map((tab) =>
      splitDocuments.has(tab.id) && tab.isEphemeral ? { ...tab, isEphemeral: false } : tab
    ),
    splitLayout: active?.layout ?? 'single',
    splitPanes: active?.panes ?? [{ id: 'pane-main', tabIds: [], activeTabId: null }],
    activePaneId: activePane?.id ?? 'pane-main',
    activeTabId: activePane?.activeTabId ?? null,
    splitSizes: active?.sizes ?? {}
  }
}

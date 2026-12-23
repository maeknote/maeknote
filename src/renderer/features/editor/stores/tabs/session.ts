// What is written to .maek/tabs.json and restored from it.

import { pruneTabGroups } from './helpers'
import type { TabStoreContext, SessionSlice } from './types'

export const createSessionSlice = ({ get, set }: TabStoreContext): SessionSlice => ({
  getSessionSnapshot: () => {
    const state = get()
    return {
      viewGroups: state.viewGroups,
      activeViewGroupId: state.activeViewGroupId,
      tabGroups: pruneTabGroups(state.tabGroups, new Set(state.viewGroups.map((view) => view.id))),
      tabs: state.tabs
        .filter(
          (t) =>
            !t.isPopup &&
            state.viewGroups.some((view) => view.panes.some((pane) => pane.activeTabId === t.id))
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
  },

  restoreSession: (session, documents) => {
    set({
      tabs: documents,
      viewGroups: session.viewGroups ?? [],
      activeViewGroupId: session.activeViewGroupId ?? '',
      tabGroups: session.tabGroups ?? []
    })
  }
})

import { create } from 'zustand'

/**
 * HTML preview tabs whose page saved a new version of its own HTML. These
 * tabs keep running and offer a manual reload instead of reloading.
 */
interface HtmlPageState {
  selfSavedTabs: Record<string, true>
  markSelfSaved: (tabId: string) => void
  clearSelfSaved: (tabId: string) => void
}

export const useHtmlPageStore = create<HtmlPageState>((set) => ({
  selfSavedTabs: {},

  markSelfSaved: (tabId) => {
    set((state) =>
      state.selfSavedTabs[tabId]
        ? state
        : { selfSavedTabs: { ...state.selfSavedTabs, [tabId]: true } }
    )
  },

  clearSelfSaved: (tabId) => {
    set((state) => {
      if (!state.selfSavedTabs[tabId]) return state
      const rest = { ...state.selfSavedTabs }
      delete rest[tabId]
      return { selfSavedTabs: rest }
    })
  }
}))

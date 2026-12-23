// Where each document was scrolled to, and how previews are zoomed and refreshed.

import type { TabStoreContext, PreviewsSlice } from './types'

export const createPreviewsSlice = ({ set }: TabStoreContext): PreviewsSlice => ({
  scrollPositionsByTabId: {},
  previewScalesByTabId: {},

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
  }
})

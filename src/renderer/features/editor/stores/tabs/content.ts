// The text of each open note, its unsaved changes, and what is known about the file on disk.

import type { TabItem } from '../../types'
import {
  assessEditableContent,
  isEditableMarkdownTab,
  isTabDirty,
  validateFrontmatterYaml
} from '../../utils/frontmatter'
import { hasPendingEdits } from '../../services/editBuffers'
import type { TabStoreContext, ContentSlice } from './types'

export const createContentSlice = ({ get, set }: TabStoreContext): ContentSlice => ({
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
        message: 'This property change exceeds the editing limit. Your existing note is unchanged.'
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
  }
})

// useExternalFileSync - Detects external file modifications and syncs open tabs
// Clean tabs: auto-reload silently
// Dirty tabs: flag a conflict; SaveProblemBanner offers the choices

import { useEffect } from 'react'
import { useTabStore } from '../stores/tabStore'
import { useHtmlPageStore } from '../stores/htmlPageStore'
import {
  getTabFileContent,
  getTabSavePath,
  isEditableMarkdownTab,
  isTabDirty
} from '../utils/frontmatter'
import { toTabOpenPayload } from '../utils/readFileView'

export function useExternalFileSync(): void {
  useEffect(() => {
    const unsub = window.api.onFileContentChanged(async (filePath) => {
      const { tabs, reloadContent, invalidatePreview, setTabSaveState } = useTabStore.getState()
      const tab = tabs.find((t) => getTabSavePath(t) === filePath)
      if (!tab) return

      if (tab.viewKind === 'preview') {
        // A page that saved its own HTML keeps its state; the pane offers a
        // reload instead. Edits from other apps still reload right away.
        if (tab.previewFormat === 'html' && (await window.api.customPageIsSelfSave(filePath))) {
          useHtmlPageStore.getState().markSelfSaved(tab.id)
          return
        }
        invalidatePreview(tab.id)
        return
      }

      if (!isEditableMarkdownTab(tab)) return

      const result = await window.api.readFile(filePath)
      if (!result.success) return
      if (result.kind !== 'markdown') return

      // Re-read the tab: it may have changed while the file was being read.
      const current = useTabStore.getState().tabs.find((t) => t.sessionId === tab.sessionId)
      if (!current || !isEditableMarkdownTab(current)) return

      // Same bytes we already know about (our own write echoed from another
      // window, or a touch): nothing to do.
      if (current.diskBaseline?.hash === result.baseline.hash) return
      if (
        result.content ===
        getTabFileContent({
          ...current,
          bodyContent: current.savedBodyContent,
          frontmatter: { ...current.frontmatter, raw: current.frontmatter.savedRaw }
        })
      ) {
        return
      }

      if (!isTabDirty(current)) {
        // Clean tab: silent reload (also clears a stale save problem).
        reloadContent(current.id, toTabOpenPayload(result))
        return
      }

      // Dirty tab: keep the draft and the old baseline, pause autosave, and
      // let the banner offer Reload / Save a copy / Overwrite.
      setTabSaveState(current.sessionId, {
        status: 'conflict',
        conflict: 'changed',
        message: 'This file was changed outside the app. Autosave is paused to keep both versions.'
      })
    })

    return unsub
  }, [])
}

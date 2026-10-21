// useExternalFileSync - Detects external file modifications and syncs open tabs
// Clean tabs: auto-reload silently
// Dirty tabs: show toast with "Reload" action

import { useEffect } from 'react'
import { useTabStore } from '../stores/tabStore'
import { useHtmlPageStore } from '../stores/htmlPageStore'
import { useToast } from '@renderer/shared/components'
import {
  getTabFileContent,
  getTabSavePath,
  isEditableMarkdownTab,
  isTabDirty
} from '../utils/frontmatter'
import { toTabOpenPayload } from '../utils/readFileView'

export function useExternalFileSync(): void {
  const { showToast } = useToast()

  useEffect(() => {
    const unsub = window.api.onFileContentChanged(async (filePath) => {
      const { tabs, reloadContent, invalidatePreview, setDiskFileContent } = useTabStore.getState()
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

      const diskContent = result.content
      const diskPayload = toTabOpenPayload(result)

      // Refresh the cached disk raw regardless of branch below — this keeps
      // hasSemanticChangeFromDisk accurate for subsequent autosaves.
      setDiskFileContent(tab.id, diskContent)

      // Disk content matches what we last saved — duplicate event, ignore
      if (
        diskContent ===
        getTabFileContent({
          ...tab,
          bodyContent: tab.savedBodyContent,
          frontmatter: { ...tab.frontmatter, raw: tab.frontmatter.savedRaw }
        })
      )
        return

      const isDirty = isTabDirty(tab)

      if (!isDirty) {
        // Clean tab: silent reload
        reloadContent(tab.id, diskPayload)
      } else {
        // Dirty tab: notify user with reload option
        showToast(`${tab.name} modified externally`, 'info', {
          label: 'Reload',
          onClick: () => {
            useTabStore.getState().reloadContent(tab.id, diskPayload)
          }
        })
      }
    })

    return unsub
  }, [showToast])
}

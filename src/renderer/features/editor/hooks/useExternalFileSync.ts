// useExternalFileSync - Detects external file modifications and syncs open tabs
// Clean tabs: auto-reload silently
// Dirty tabs: show toast with "Reload" action

import { useEffect } from 'react'
import { useTabStore } from '../stores/tabStore'
import { useToast } from '@renderer/shared/components'

export function useExternalFileSync(): void {
  const { showToast } = useToast()

  useEffect(() => {
    const unsub = window.api.onFileContentChanged(async (filePath) => {
      const { tabs, reloadContent } = useTabStore.getState()
      const tab = tabs.find((t) => t.id === filePath)
      if (!tab) return
      if (tab.viewKind !== 'editor') return

      const result = await window.api.readFile(filePath)
      if (!result.success) return
      if (result.kind !== 'markdown') return

      const diskContent = result.content

      // Disk content matches what we last saved — duplicate event, ignore
      if (diskContent === tab.savedContent) return

      const isDirty = tab.content !== tab.savedContent

      if (!isDirty) {
        // Clean tab: silent reload
        reloadContent(tab.id, diskContent)
      } else {
        // Dirty tab: notify user with reload option
        showToast(`${tab.name} modified externally`, 'info', {
          label: 'Reload',
          onClick: () => {
            useTabStore.getState().reloadContent(tab.id, diskContent)
          },
        })
      }
    })

    return unsub
  }, [showToast])
}

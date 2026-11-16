import { useEffect, useCallback } from 'react'
import { useLayout } from '@renderer/context'
import { useTabStore } from '../stores/tabStore'
import { createNewNote } from '../utils/createNewNote'
import { closeTabAfterSave, describeUnsavedOutcome } from '../services/tabSaveService'
import { useToast } from '@renderer/shared/components'

interface GlobalShortcutCallbacks {
  onOpenFilePicker: (commandMode?: boolean) => void
}

export function useGlobalShortcuts({ onOpenFilePicker }: GlobalShortcutCallbacks): void {
  const { toggleLeft } = useLayout()
  const { showToast } = useToast()

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return

      switch (e.key) {
        case 'n':
          e.preventDefault()
          createNewNote()
          break
        case 'P':
        case 'p':
        case 'o':
          e.preventDefault()
          onOpenFilePicker(e.shiftKey)
          break
        case 'w':
          e.preventDefault()
          {
            const { activeTabId } = useTabStore.getState()
            if (activeTabId) {
              void closeTabAfterSave(activeTabId).then((closed) => {
                if (closed) return
                const status = useTabStore.getState().tabs.find((t) => t.id === activeTabId)
                  ?.saveState?.status
                showToast(
                  describeUnsavedOutcome(status === 'conflict' ? 'conflict' : 'error'),
                  'error'
                )
              })
            }
          }
          break
        case 'T':
        case 't':
          if (!e.shiftKey) return
          e.preventDefault()
          useTabStore.getState().reopenLastClosedTab()
          break
        case '[':
          e.preventDefault()
          toggleLeft()
          break
        default:
          // ⌘1-9: Switch to tab by index
          if (e.key >= '1' && e.key <= '9') {
            e.preventDefault()
            const index = parseInt(e.key) - 1
            const { tabs, setActiveTab } = useTabStore.getState()
            if (index < tabs.length) {
              setActiveTab(tabs[index].id)
            }
          }
      }
    },
    [toggleLeft, onOpenFilePicker, showToast]
  )

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [handleKeyDown])
}

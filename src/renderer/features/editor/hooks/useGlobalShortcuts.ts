import { useEffect, useCallback } from 'react'
import { useLayout } from '@renderer/context'
import { useTabStore } from '../stores/tabStore'
import { createNewNote } from '../utils/createNewNote'

interface GlobalShortcutCallbacks {
  onOpenFilePicker: () => void
}

export function useGlobalShortcuts({ onOpenFilePicker }: GlobalShortcutCallbacks): void {
  const { toggleLeft, toggleRight } = useLayout()

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return

      switch (e.key) {
        case 'n':
          e.preventDefault()
          createNewNote()
          break
        case 'p':
        case 'o':
          e.preventDefault()
          onOpenFilePicker()
          break
        case 'w':
          e.preventDefault()
          {
            const { activeTabId, closeTab } = useTabStore.getState()
            if (activeTabId) closeTab(activeTabId)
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
        case ']':
          e.preventDefault()
          toggleRight()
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
    [toggleLeft, toggleRight, onOpenFilePicker]
  )

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [handleKeyDown])
}

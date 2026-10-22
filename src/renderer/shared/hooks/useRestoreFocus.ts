/**
 * useRestoreFocus Hook
 *
 * Remembers the element that had focus when a dialog opened and returns an
 * `onCloseAutoFocus` handler that moves focus back to it. Radix Dialog only
 * restores focus to a `Dialog.Trigger`; dialogs opened from a store, shortcut,
 * or context menu need this instead.
 */

import { useCallback, useLayoutEffect, useRef } from 'react'

export function useRestoreFocus(open: boolean): (event: Event) => void {
  const previousRef = useRef<HTMLElement | null>(null)

  // Layout effects of this component run before the dialog's focus scope
  // moves focus inside (a passive effect), so activeElement is still the opener.
  useLayoutEffect(() => {
    if (!open) return
    const active = document.activeElement
    previousRef.current = active instanceof HTMLElement && active !== document.body ? active : null
  }, [open])

  return useCallback((event: Event) => {
    const previous = previousRef.current
    previousRef.current = null
    if (previous?.isConnected) {
      event.preventDefault()
      previous.focus({ preventScroll: true })
    }
  }, [])
}

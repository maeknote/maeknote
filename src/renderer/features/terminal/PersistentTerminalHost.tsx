import { useLayoutEffect, useState, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { TerminalView } from './TerminalView'
import { useTerminalStore } from './stores/terminalStore'
import { clearPersistentTerminalRefs, setPersistentTerminalRefs } from './persistentTerminalRefs'

/**
 * Keeps the terminal (xterm + PTY) alive across right panel collapse and
 * chat/terminal tab switches. Lazy-mounts on first activation, then never
 * unmounts until the window closes.
 *
 * The portal target is a stable DOM node created once via document.createElement.
 * We imperatively move that node between RightPanel's slot (when registered)
 * and an off-screen hidden host. Keeping the portal target identity stable
 * prevents React from unmounting TerminalView — which would otherwise trigger
 * useTerminal's cleanup and kill the PTY.
 */
function createMountElement(): HTMLDivElement {
  const el = document.createElement('div')
  el.setAttribute('data-terminal-mount', '')
  el.style.flex = '1 1 auto'
  el.style.minHeight = '0'
  el.style.display = 'flex'
  el.style.flexDirection = 'column'
  return el
}

export function PersistentTerminalHost(): ReactElement | null {
  const hasBeenActivated = useTerminalStore((s) => s.hasBeenActivated)
  const portalTarget = useTerminalStore((s) => s.portalTarget)
  const [hiddenHost, setHiddenHost] = useState<HTMLDivElement | null>(null)
  const [mount] = useState<HTMLDivElement>(() => createMountElement())

  useLayoutEffect(() => {
    const parent = portalTarget ?? hiddenHost
    if (parent && mount.parentElement !== parent) {
      parent.appendChild(mount)
    }
  })

  useLayoutEffect(() => {
    if (!hiddenHost) return
    setPersistentTerminalRefs(mount, hiddenHost)
    return () => clearPersistentTerminalRefs()
  }, [mount, hiddenHost])

  if (!hasBeenActivated) return null

  return (
    <>
      <div
        ref={setHiddenHost}
        aria-hidden
        style={{
          position: 'fixed',
          left: -99999,
          top: 0,
          width: 1000,
          height: 800,
          overflow: 'hidden',
          pointerEvents: 'none',
          visibility: 'hidden',
          display: 'flex',
          flexDirection: 'column'
        }}
      />
      {createPortal(<TerminalView visible={portalTarget !== null} />, mount)}
    </>
  )
}

import { useState, useCallback, useEffect, useLayoutEffect, useRef, type ReactElement } from 'react'
import { ChatPanel } from './ChatPanel'
import { Header } from './components/Header'
import { useTerminalStore } from '../terminal'
import { parkTerminalMount } from '../terminal/persistentTerminalRefs'

export type RightPanelTab = 'chat' | 'terminal'

const STORAGE_KEY = 'rightPanelTab'

function getInitialTab(): RightPanelTab {
  const saved = localStorage.getItem(STORAGE_KEY)
  return saved === 'chat' || saved === 'terminal' ? saved : 'terminal'
}

export function RightPanel(): ReactElement {
  const [activeTab, setActiveTab] = useState<RightPanelTab>(getInitialTab)
  const slotRef = useRef<HTMLDivElement>(null)
  const setPortalTarget = useTerminalStore((s) => s.setPortalTarget)
  const setActivated = useTerminalStore((s) => s.setActivated)

  // Publish the slot as the portal target. On unmount (panel collapse) we
  // first park the terminal mount node back into the off-screen hidden host
  // synchronously — before React removes the slot from the DOM — so xterm is
  // never orphaned mid-flight.
  useLayoutEffect(() => {
    setPortalTarget(slotRef.current)
    return () => {
      parkTerminalMount()
      setPortalTarget(null)
    }
  }, [setPortalTarget])

  // If the persisted tab is 'terminal', spawn the PTY on mount.
  useEffect(() => {
    if (activeTab === 'terminal') {
      setActivated()
    }
  }, [activeTab, setActivated])

  const handleTabChange = useCallback(
    (tab: RightPanelTab) => {
      setActiveTab(tab)
      localStorage.setItem(STORAGE_KEY, tab)
      if (tab === 'terminal') {
        setActivated()
      }
    },
    [setActivated]
  )

  return (
    <div className="h-full flex flex-col">
      <Header activeTab={activeTab} onTabChange={handleTabChange} />

      {/* Keep-alive: both rendered, toggle visibility */}
      <div
        className="flex-1 flex flex-col min-h-0"
        style={
          activeTab === 'chat'
            ? undefined
            : { visibility: 'hidden', height: 0, overflow: 'hidden', position: 'absolute' }
        }
      >
        <ChatPanel />
      </div>

      {/* Portal slot: PersistentTerminalHost portals the terminal DOM here. */}
      <div
        ref={slotRef}
        className="flex-1 flex flex-col min-h-0"
        style={
          activeTab === 'terminal'
            ? undefined
            : { visibility: 'hidden', height: 0, overflow: 'hidden', position: 'absolute' }
        }
      />
    </div>
  )
}

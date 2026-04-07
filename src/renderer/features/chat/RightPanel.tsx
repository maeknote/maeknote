import { useState, useCallback, type ReactElement } from 'react'
import { ChatPanel } from './ChatPanel'
import { Header } from './components/Header'
import { TerminalView } from '../terminal'

export type RightPanelTab = 'chat' | 'terminal'

const STORAGE_KEY = 'rightPanelTab'

function getInitialTab(): RightPanelTab {
  const saved = localStorage.getItem(STORAGE_KEY)
  return saved === 'chat' || saved === 'terminal' ? saved : 'terminal'
}

export function RightPanel(): ReactElement {
  const [activeTab, setActiveTab] = useState<RightPanelTab>(getInitialTab)

  const handleTabChange = useCallback((tab: RightPanelTab) => {
    setActiveTab(tab)
    localStorage.setItem(STORAGE_KEY, tab)
  }, [])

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

      <TerminalView visible={activeTab === 'terminal'} />
    </div>
  )
}

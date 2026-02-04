import { useState, useRef, useCallback } from 'react'
import { ChevronDown, SquarePen, ChevronFirst } from 'lucide-react'
import { useChatStore } from '../stores/chatStore'
import { useSessionStore, useActiveSession } from '../stores/sessionStore'
import { useLayout } from '@renderer/context'
import { HistoryPopover } from './overlays/HistoryPopover'
import { MOCK_MESSAGES } from '../mocks'

export function Header() {
  const [showHistory, setShowHistory] = useState(false)
  const historyTriggerRef = useRef<HTMLButtonElement>(null)
  const { toggleRight } = useLayout()

  const activeSession = useActiveSession()

  const handleNewChat = useCallback(() => {
    useChatStore.getState().clearMessages()
    useSessionStore.getState().createSession()
  }, [])

  const handleSelectSession = useCallback((id: string) => {
    useSessionStore.getState().setActiveSession(id)
    const messages = MOCK_MESSAGES[id]
    if (messages) {
      useChatStore.getState().loadMessages(messages)
    } else {
      useChatStore.getState().clearMessages()
    }
  }, [])

  return (
    <div
      className="h-[38px] pl-5 pr-4 flex items-center justify-between shrink-0"
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
    >
      {/* Left: History trigger + New chat */}
      <div
        className="flex items-center gap-2"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        <button
          ref={historyTriggerRef}
          onClick={() => setShowHistory(!showHistory)}
          className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-text hover:text-neutral-ink transition-colors"
        >
          <span className="max-w-[140px] truncate">
            {activeSession?.title ?? 'New Chat'}
          </span>
          <ChevronDown className="w-3 h-3" />
        </button>
        <button
          onClick={handleNewChat}
          className="flex items-center justify-center w-7 h-7 rounded-full text-muted-text hover:text-neutral-ink hover:bg-black/5 transition-colors"
          aria-label="New chat"
        >
          <SquarePen className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Right: Panel toggle */}
      <button
        onClick={toggleRight}
        className="group relative flex items-center justify-center w-8 h-8 rounded-full bg-white/50 hover:bg-white/80 backdrop-blur-sm border border-black/5 shadow-[0_2px_5px_rgba(0,0,0,0.03),inset_0_0_0_1px_rgba(255,255,255,0.8)] hover:shadow-[0_4px_8px_rgba(0,0,0,0.06),inset_0_0_0_1px_rgba(255,255,255,0.9)] transition-all duration-300 ease-out text-neutral-ink/60 hover:text-neutral-ink"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        aria-label="Close right panel"
      >
        <ChevronFirst className="w-4 h-4 rotate-180 transition-transform duration-300 group-hover:scale-110" />
      </button>

      {/* History popover */}
      {showHistory && historyTriggerRef.current && (
        <HistoryPopover
          anchorEl={historyTriggerRef.current}
          onSelectSession={handleSelectSession}
          onClose={() => setShowHistory(false)}
        />
      )}
    </div>
  )
}

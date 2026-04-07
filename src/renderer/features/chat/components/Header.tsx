import { useState, useRef, useCallback, type ReactElement } from 'react'
import { ChevronDown, SquarePen, TerminalSquare, MessageSquare } from 'lucide-react'
import { PanelIcon } from '@renderer/shared/components'
import { useChatStore } from '../stores/chatStore'
import { useSessionStore, useActiveSession } from '../stores/sessionStore'
import { useLayout } from '@renderer/context'
import { HistoryPopover } from './overlays/HistoryPopover'
import type { ChatMessage } from '../types'
import type { RightPanelTab } from '../RightPanel'

interface HeaderProps {
  activeTab: RightPanelTab
  onTabChange: (tab: RightPanelTab) => void
}

export function Header({ activeTab, onTabChange }: HeaderProps): ReactElement {
  const [showHistory, setShowHistory] = useState(false)
  const historyTriggerRef = useRef<HTMLButtonElement>(null)
  const { toggleRight } = useLayout()

  const activeSession = useActiveSession()

  const handleNewChat = useCallback(async () => {
    useChatStore.getState().clearMessages()
    await useSessionStore.getState().createSession()
  }, [])

  const handleSelectSession = useCallback(async (id: string) => {
    useSessionStore.getState().setActiveSession(id)
    const result = await window.api.chatGetMessages(id)
    if (result.success && result.messages.length > 0) {
      const messages: ChatMessage[] = result.messages.map((m) => ({
        id: m.id,
        role: m.role as 'user' | 'assistant',
        content: m.content,
        timestamp: m.createdAt,
        ...(m.fileContexts && m.fileContexts.length > 0
          ? {
              attachments: m.fileContexts.map((ctx, index) => ({
                id: `${m.id}-ctx-${index}`,
                kind: ctx.kind,
                filePath: ctx.filePath,
                fileName: ctx.fileName,
                content: ctx.content,
                ...(ctx.startLine != null ? { startLine: ctx.startLine } : {}),
                ...(ctx.endLine != null ? { endLine: ctx.endLine } : {})
              }))
            }
          : {})
      }))
      useChatStore.getState().loadMessages(messages)
    } else {
      useChatStore.getState().clearMessages()
    }
  }, [])

  return (
    <div
      className="h-[38px] pl-3 pr-2 flex items-center shrink-0 gap-2"
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
    >
      {/* Left: Toggle switch — click anywhere to swap */}
      <button
        onClick={() => onTabChange(activeTab === 'chat' ? 'terminal' : 'chat')}
        className="flex items-center rounded-full border border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-white/[0.03] p-0.5 cursor-pointer"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        aria-label="Toggle between Terminal and Chat"
      >
        <span
          className={`flex items-center justify-center w-6 h-6 rounded-full transition-colors ${
            activeTab === 'terminal'
              ? 'bg-black/10 dark:bg-white/15 text-neutral-ink'
              : 'text-muted-text'
          }`}
        >
          <TerminalSquare className="w-3.5 h-3.5" />
        </span>
        <span
          className={`flex items-center justify-center w-6 h-6 rounded-full transition-colors ${
            activeTab === 'chat'
              ? 'bg-black/10 dark:bg-white/15 text-neutral-ink'
              : 'text-muted-text'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" />
        </span>
      </button>

      {/* Center: Chat context controls (only when chat tab active) */}
      {activeTab === 'chat' && (
        <div
          className="flex items-center gap-1 min-w-0 flex-1"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          <button
            ref={historyTriggerRef}
            onClick={() => setShowHistory(!showHistory)}
            className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-text hover:text-neutral-ink transition-colors min-w-0"
          >
            <span className="max-w-[120px] truncate">
              {activeSession?.title ?? 'New Chat'}
            </span>
            <ChevronDown className="w-3 h-3 shrink-0" />
          </button>
          <button
            onClick={handleNewChat}
            className="flex items-center justify-center w-6 h-6 rounded-full text-muted-text hover:text-neutral-ink hover:bg-black/5 transition-colors shrink-0"
            aria-label="New chat"
          >
            <SquarePen className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Spacer when terminal tab is active */}
      {activeTab === 'terminal' && <div className="flex-1" />}

      {/* Right: Panel toggle — always visible */}
      <button
        onClick={toggleRight}
        className="flex items-center justify-center w-7 h-7 rounded-full text-muted-text hover:text-neutral-ink hover:bg-black/5 transition-colors shrink-0"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        aria-label="Close right panel"
      >
        <PanelIcon side="right" isExpanded={true} size={16} />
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

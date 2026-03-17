import { useState, useRef, useCallback } from 'react'
import { ChevronDown, SquarePen } from 'lucide-react'
import { PanelIcon } from '@renderer/shared/components'
import { useChatStore } from '../stores/chatStore'
import { useSessionStore, useActiveSession } from '../stores/sessionStore'
import { useLayout } from '@renderer/context'
import { HistoryPopover } from './overlays/HistoryPopover'
import type { ChatMessage } from '../types'

export function Header() {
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
          <span className="max-w-[140px] truncate">{activeSession?.title ?? 'New Chat'}</span>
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
        className="flex items-center justify-center w-8 h-8 rounded-full text-muted-text hover:text-neutral-ink hover:bg-black/5 transition-colors"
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

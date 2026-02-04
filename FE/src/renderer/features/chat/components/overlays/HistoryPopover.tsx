import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Search } from 'lucide-react'
import { useSessions, useSessionStore, useSearchQuery } from '../../stores/sessionStore'

interface HistoryPopoverProps {
  anchorEl: HTMLElement
  onSelectSession: (id: string) => void
  onClose: () => void
}

function formatRelativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

export function HistoryPopover({ anchorEl, onSelectSession, onClose }: HistoryPopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{ left: number; top: number }>({ left: 0, top: 0 })

  const sessions = useSessions()
  const searchQuery = useSearchQuery()
  const setSearchQuery = useSessionStore.getState().setSearchQuery

  const filteredSessions = searchQuery
    ? sessions.filter((s) => s.title.toLowerCase().includes(searchQuery.toLowerCase()))
    : sessions

  // Calculate position from anchor (below the trigger)
  useEffect(() => {
    const rect = anchorEl.getBoundingClientRect()
    setPosition({
      left: rect.left,
      top: rect.bottom + 4,
    })
  }, [anchorEl])

  // Viewport boundary adjustment
  useEffect(() => {
    if (popoverRef.current) {
      const rect = popoverRef.current.getBoundingClientRect()
      if (rect.bottom > window.innerHeight) {
        popoverRef.current.style.top = `${position.top - rect.height - anchorEl.offsetHeight - 8}px`
      }
      if (rect.right > window.innerWidth) {
        popoverRef.current.style.left = `${window.innerWidth - rect.width - 8}px`
      }
    }
  }, [position, anchorEl])

  // Close on outside click and Escape
  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', handleMouseDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleMouseDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose])

  const popover = (
    <div
      ref={popoverRef}
      className="chat-popover"
      style={{ left: position.left, top: position.top, minWidth: 260 }}
    >
      {/* Search bar */}
      <div className="flex items-center gap-2 px-2 py-1.5 mb-1">
        <Search className="w-3.5 h-3.5 text-muted-text flex-shrink-0" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search conversations..."
          className="w-full text-sm bg-transparent text-neutral-ink placeholder:text-muted-text focus:outline-none"
          autoFocus
        />
      </div>
      <div className="chat-menu-separator" />

      {/* Session list */}
      <div className="max-h-[240px] overflow-y-auto chat-scroll-hide">
        {filteredSessions.length === 0 ? (
          <div className="px-3 py-4 text-center text-xs text-muted-text">No conversations</div>
        ) : (
          filteredSessions.map((session) => (
            <button
              key={session.id}
              className="chat-menu-item"
              onClick={() => {
                onSelectSession(session.id)
                onClose()
              }}
            >
              <span className="flex-1 truncate">{session.title}</span>
              <span className="text-[11px] text-muted-text flex-shrink-0">
                {formatRelativeTime(session.updatedAt)}
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  )

  return createPortal(popover, document.body)
}

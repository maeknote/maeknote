import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { useSessions, useSessionStore, useSearchQuery } from '../../stores/sessionStore'
import { FloatingMenu, MenuSeparator } from '@renderer/shared/components'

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
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)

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
      x: rect.left,
      y: rect.bottom,
    })
  }, [anchorEl])

  return (
    <FloatingMenu
      isOpen={!!position}
      position={position}
      onClose={onClose}
      minWidth={260}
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
      <MenuSeparator />

      {/* Session list */}
      <div className="max-h-[240px] overflow-y-auto chat-scroll-hide">
        {filteredSessions.length === 0 ? (
          <div className="px-3 py-4 text-center text-xs text-muted-text">No conversations</div>
        ) : (
          filteredSessions.map((session) => (
            <button
              key={session.id}
              className="menu-item"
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
    </FloatingMenu>
  )
}

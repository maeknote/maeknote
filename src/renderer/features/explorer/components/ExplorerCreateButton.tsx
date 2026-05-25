import { useCallback, useRef, useState, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import {
  AudioLines,
  BarChart3,
  Calendar,
  ChevronRight,
  Columns3,
  FilePlus,
  FolderPlus,
  GanttChart,
  Plus,
  Table
} from 'lucide-react'
import { MenuItem } from '@renderer/shared/components'
import type { DatabaseViewType } from '@shared/types'

interface ExplorerCreateButtonProps {
  onCreateNote: () => void
  onCreateDatabase: (viewType: DatabaseViewType) => void
  onCreateMeetingNote: () => void
  onCreateFolder: () => void
}

interface DatabaseTypeOption {
  type: DatabaseViewType
  label: string
  icon: ReactElement
  enabled: boolean
}

const DATABASE_TYPE_OPTIONS: DatabaseTypeOption[] = [
  { type: 'table', label: 'Table', icon: <Table className="w-3.5 h-3.5" />, enabled: true },
  {
    type: 'kanban',
    label: 'Kanban Board',
    icon: <Columns3 className="w-3.5 h-3.5" />,
    enabled: true
  },
  {
    type: 'timeline',
    label: 'Timeline',
    icon: <GanttChart className="w-3.5 h-3.5" />,
    enabled: true
  },
  {
    type: 'calendar',
    label: 'Calendar',
    icon: <Calendar className="w-3.5 h-3.5" />,
    enabled: true
  },
  { type: 'chart', label: 'Chart', icon: <BarChart3 className="w-3.5 h-3.5" />, enabled: false }
]

export function ExplorerCreateButton({
  onCreateNote,
  onCreateDatabase,
  onCreateMeetingNote,
  onCreateFolder
}: ExplorerCreateButtonProps): ReactElement {
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const databaseItemRef = useRef<HTMLDivElement | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)
  const [databaseSubmenuPosition, setDatabaseSubmenuPosition] = useState<{
    x: number
    y: number
  } | null>(null)

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const openMenu = useCallback(() => {
    clearCloseTimer()
    const rect = buttonRef.current?.getBoundingClientRect()
    if (!rect) return
    setPosition({ x: rect.right - 180, y: rect.bottom + 4 })
  }, [clearCloseTimer])

  const closeMenu = useCallback(() => {
    clearCloseTimer()
    setPosition(null)
    setDatabaseSubmenuPosition(null)
  }, [clearCloseTimer])

  const scheduleClose = useCallback(() => {
    clearCloseTimer()
    closeTimerRef.current = setTimeout(closeMenu, 120)
  }, [clearCloseTimer, closeMenu])

  const runAndClose = useCallback(
    (action: () => void) => {
      action()
      closeMenu()
    },
    [closeMenu]
  )

  const openDatabaseSubmenu = useCallback(() => {
    clearCloseTimer()
    const rect = databaseItemRef.current?.getBoundingClientRect()
    if (!rect) return
    setDatabaseSubmenuPosition({ x: rect.right, y: rect.top })
  }, [clearCloseTimer])

  const closeDatabaseSubmenu = useCallback(() => {
    setDatabaseSubmenuPosition(null)
  }, [])

  return (
    <>
      <div className="relative group" onMouseEnter={openMenu} onMouseLeave={scheduleClose}>
        <button
          ref={buttonRef}
          onClick={() => runAndClose(onCreateNote)}
          className="flex items-center justify-center w-7 h-7 rounded-md text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
          aria-label="Create"
        >
          <Plus className="w-4 h-4" />
        </button>
        <span className="absolute top-full right-0 mt-1.5 px-2 py-1 text-xs text-white bg-neutral-800 dark:bg-neutral-700 rounded-md whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity">
          Create
        </span>
      </div>

      {position &&
        createPortal(
          <div
            className="fixed z-50 glass-surface menu-container animate-menu-in"
            style={{ left: position.x, top: position.y, minWidth: 180 }}
            role="menu"
            onMouseEnter={clearCloseTimer}
            onMouseLeave={scheduleClose}
          >
            <MenuItem
              icon={<FilePlus className="w-4 h-4" />}
              label="New Note"
              onMouseEnter={closeDatabaseSubmenu}
              onClick={() => runAndClose(onCreateNote)}
            />
            <div ref={databaseItemRef} onMouseEnter={openDatabaseSubmenu}>
              <button
                type="button"
                role="menuitem"
                className="menu-item"
                onClick={() => runAndClose(() => onCreateDatabase('table'))}
              >
                <span className="menu-item-icon">
                  <Table className="w-4 h-4" />
                </span>
                <span className="menu-item-label flex-1">New Database</span>
                <ChevronRight className="w-3 h-3 text-muted-text" />
              </button>
            </div>
            <MenuItem
              icon={<AudioLines className="w-4 h-4" />}
              label="New Meeting Note"
              onMouseEnter={closeDatabaseSubmenu}
              onClick={() => runAndClose(onCreateMeetingNote)}
            />
            <MenuItem
              icon={<FolderPlus className="w-4 h-4" />}
              label="New Folder"
              onMouseEnter={closeDatabaseSubmenu}
              onClick={() => runAndClose(onCreateFolder)}
            />
          </div>,
          document.body
        )}

      {databaseSubmenuPosition &&
        createPortal(
          <div
            className="fixed z-50 glass-surface menu-container animate-menu-in"
            style={{
              left: databaseSubmenuPosition.x,
              top: databaseSubmenuPosition.y,
              minWidth: 160
            }}
            role="menu"
            onMouseEnter={clearCloseTimer}
            onMouseLeave={scheduleClose}
          >
            {DATABASE_TYPE_OPTIONS.map((option) => (
              <MenuItem
                key={option.type}
                icon={option.icon}
                label={option.label}
                disabled={!option.enabled}
                onClick={() => {
                  if (option.enabled) runAndClose(() => onCreateDatabase(option.type))
                }}
              />
            ))}
          </div>,
          document.body
        )}
    </>
  )
}

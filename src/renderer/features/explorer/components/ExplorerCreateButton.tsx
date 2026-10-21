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
import { MenuItem, useDismissible } from '@renderer/shared/components'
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

/**
 * "Add new" sidebar row. A click opens the create menu below the row; the
 * database submenu opens on hover.
 */
export function ExplorerCreateButton({
  onCreateNote,
  onCreateDatabase,
  onCreateMeetingNote,
  onCreateFolder
}: ExplorerCreateButtonProps): ReactElement {
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const submenuRef = useRef<HTMLDivElement | null>(null)
  const databaseItemRef = useRef<HTMLDivElement | null>(null)
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)
  const [databaseSubmenuPosition, setDatabaseSubmenuPosition] = useState<{
    x: number
    y: number
  } | null>(null)

  const closeMenu = useCallback(() => {
    setPosition(null)
    setDatabaseSubmenuPosition(null)
  }, [])

  const toggleMenu = useCallback(() => {
    if (position) {
      closeMenu()
      return
    }
    const rect = buttonRef.current?.getBoundingClientRect()
    if (!rect) return
    setPosition({ x: rect.left, y: rect.bottom + 4 })
  }, [closeMenu, position])

  useDismissible({
    isOpen: position !== null,
    onClose: closeMenu,
    refs: [buttonRef, menuRef, submenuRef]
  })

  const runAndClose = useCallback(
    (action: () => void) => {
      action()
      closeMenu()
    },
    [closeMenu]
  )

  const openDatabaseSubmenu = useCallback(() => {
    const rect = databaseItemRef.current?.getBoundingClientRect()
    if (!rect) return
    setDatabaseSubmenuPosition({ x: rect.right, y: rect.top })
  }, [])

  const closeDatabaseSubmenu = useCallback(() => {
    setDatabaseSubmenuPosition(null)
  }, [])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggleMenu}
        className="w-full h-8 px-2 rounded-md flex items-center gap-2 text-sm text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
        aria-haspopup="menu"
        aria-expanded={position !== null}
      >
        <Plus size={15} className="shrink-0" />
        <span>Add new</span>
      </button>

      {position &&
        createPortal(
          <div
            ref={menuRef}
            className="fixed z-50 glass-surface menu-container animate-menu-in"
            style={{ left: position.x, top: position.y, minWidth: 180 }}
            role="menu"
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

      {position &&
        databaseSubmenuPosition &&
        createPortal(
          <div
            ref={submenuRef}
            className="fixed z-50 glass-surface menu-container animate-menu-in"
            style={{
              left: databaseSubmenuPosition.x,
              top: databaseSubmenuPosition.y,
              minWidth: 160
            }}
            role="menu"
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

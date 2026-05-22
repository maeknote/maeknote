/**
 * DatabaseTypeSubmenu - Hover-triggered submenu for choosing a database view type.
 *
 * Used by both the header "New Database" button and the context menu.
 * Currently only "Table" is functional; other types are displayed but disabled.
 *
 * Both variants render the submenu via portal (createPortal) to escape
 * overflow:hidden ancestors and avoid nested backdrop-filter stacking.
 * Hover stability is achieved by attaching mouseenter/mouseleave directly
 * to the portal DOM node via a callback ref, sharing a close-timer with
 * the trigger element.
 */

import { type ReactElement, useRef, useState, useCallback, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Table, Columns3, GanttChart, Calendar, BarChart3, ChevronRight } from 'lucide-react'
import { MenuItem } from '@renderer/shared/components'
import type { DatabaseViewType } from '@shared/types'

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

/** Shared hook: portal submenu with hover-stable open/close. */
function useHoverSubmenu() {
  const [isOpen, setIsOpen] = useState(false)
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)
  const triggerRef = useRef<HTMLDivElement>(null)
  const portalRef = useRef<HTMLDivElement | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const scheduleClose = useCallback(() => {
    clearTimer()
    timerRef.current = setTimeout(() => {
      setIsOpen(false)
      setPosition(null)
    }, 120)
  }, [clearTimer])

  const openFromTrigger = useCallback(() => {
    clearTimer()
    const el = triggerRef.current
    if (el) {
      const rect = el.getBoundingClientRect()
      setPosition({ x: rect.right, y: rect.top })
      setIsOpen(true)
    }
  }, [clearTimer])

  // Attach hover listeners to the portal DOM node so entering it cancels close.
  // Also stop mousedown propagation so that an enclosing FloatingMenu's
  // useDismissible (attached at document) does not treat clicks inside this
  // submenu portal as "outside" and close the parent menu before the click
  // handler on a MenuItem can run.
  useEffect(() => {
    const node = portalRef.current
    if (!node) return

    const handleEnter = (): void => {
      clearTimer()
    }
    const handleLeave = (): void => {
      scheduleClose()
    }
    const stopMouseDown = (e: MouseEvent): void => {
      e.stopPropagation()
    }

    node.addEventListener('mouseenter', handleEnter)
    node.addEventListener('mouseleave', handleLeave)
    node.addEventListener('mousedown', stopMouseDown)
    return () => {
      node.removeEventListener('mouseenter', handleEnter)
      node.removeEventListener('mouseleave', handleLeave)
      node.removeEventListener('mousedown', stopMouseDown)
    }
  }, [isOpen, clearTimer, scheduleClose])

  return {
    isOpen,
    position,
    triggerRef,
    portalRef,
    openFromTrigger,
    scheduleClose,
    setIsOpen,
    setPosition
  }
}

function SubmenuPortal({
  position,
  portalRef,
  onSelect
}: {
  position: { x: number; y: number }
  portalRef: React.RefObject<HTMLDivElement | null>
  onSelect: (type: DatabaseViewType) => void
}): ReactElement {
  return createPortal(
    <div
      ref={portalRef}
      className="fixed z-50 glass-surface menu-container animate-menu-in"
      style={{ left: position.x, top: position.y, minWidth: 160 }}
      role="menu"
    >
      {DATABASE_TYPE_OPTIONS.map((opt) => (
        <MenuItem
          key={opt.type}
          icon={opt.icon}
          label={opt.label}
          disabled={!opt.enabled}
          onClick={() => {
            if (opt.enabled) onSelect(opt.type)
          }}
        />
      ))}
    </div>,
    document.body
  )
}

/* ─── Header button variant ─── */

interface DatabaseButtonWithSubmenuProps {
  onCreateDatabase: (viewType: DatabaseViewType) => void
}

export function DatabaseButtonWithSubmenu({
  onCreateDatabase
}: DatabaseButtonWithSubmenuProps): ReactElement {
  const {
    isOpen,
    position,
    triggerRef,
    portalRef,
    openFromTrigger,
    scheduleClose,
    setIsOpen,
    setPosition
  } = useHoverSubmenu()

  const handleSelect = useCallback(
    (type: DatabaseViewType) => {
      setIsOpen(false)
      setPosition(null)
      onCreateDatabase(type)
    },
    [onCreateDatabase, setIsOpen, setPosition]
  )

  return (
    <div
      ref={triggerRef}
      className="relative group"
      onMouseEnter={openFromTrigger}
      onMouseLeave={scheduleClose}
    >
      <button
        onClick={() => onCreateDatabase('table')}
        className="flex items-center justify-center w-7 h-7 rounded-md text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
        aria-label="New database"
      >
        <Table className="w-4 h-4" />
      </button>
      <span className="absolute top-full left-1/2 -translate-x-1/2 mt-1.5 px-2 py-1 text-xs text-white bg-neutral-800 dark:bg-neutral-700 rounded-md whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity">
        New Database
      </span>
      {isOpen && position && (
        <SubmenuPortal position={position} portalRef={portalRef} onSelect={handleSelect} />
      )}
    </div>
  )
}

/* ─── Context menu variant ─── */

interface DatabaseContextMenuItemProps {
  icon: ReactElement
  label: string
  onSelect: (type: DatabaseViewType) => void
}

export function DatabaseContextMenuItem({
  icon,
  label,
  onSelect
}: DatabaseContextMenuItemProps): ReactElement {
  const {
    isOpen,
    position,
    triggerRef,
    portalRef,
    openFromTrigger,
    scheduleClose,
    setIsOpen,
    setPosition
  } = useHoverSubmenu()

  const handleSelect = useCallback(
    (type: DatabaseViewType) => {
      setIsOpen(false)
      setPosition(null)
      onSelect(type)
    },
    [onSelect, setIsOpen, setPosition]
  )

  return (
    <div ref={triggerRef} onMouseEnter={openFromTrigger} onMouseLeave={scheduleClose}>
      <button
        type="button"
        role="menuitem"
        className="menu-item"
        onClick={() => handleSelect('table')}
      >
        <span className="menu-item-icon">{icon}</span>
        <span className="menu-item-label flex-1">{label}</span>
        <ChevronRight className="w-3 h-3 text-muted-text" />
      </button>
      {isOpen && position && (
        <SubmenuPortal position={position} portalRef={portalRef} onSelect={handleSelect} />
      )}
    </div>
  )
}

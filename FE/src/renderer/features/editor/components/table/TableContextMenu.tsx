import { useEffect, useRef } from 'react'
import { ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Trash2 } from 'lucide-react'
import type { TableMenuAction } from '../../types'

interface TableContextMenuProps {
  type: 'row' | 'column'
  position: { x: number; y: number }
  targetIndex: number
  onAction: (action: TableMenuAction) => void
  onClose: () => void
  isHeader?: boolean
}

interface MenuItem {
  label: string
  action: TableMenuAction
  icon: React.ReactNode
  disabled?: boolean
}

export function TableContextMenu({
  type,
  position,
  targetIndex: _targetIndex,
  onAction,
  onClose,
  isHeader = false,
}: TableContextMenuProps) {
  // targetIndex is passed for context but action handler uses it via parent
  void _targetIndex
  const menuRef = useRef<HTMLDivElement>(null)

  // Close on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose()
      }
    }

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleEscape)

    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [onClose])

  // Adjust position to keep menu in viewport
  useEffect(() => {
    if (menuRef.current) {
      const rect = menuRef.current.getBoundingClientRect()
      const viewportWidth = window.innerWidth
      const viewportHeight = window.innerHeight

      if (rect.right > viewportWidth) {
        menuRef.current.style.left = `${position.x - rect.width}px`
      }
      if (rect.bottom > viewportHeight) {
        menuRef.current.style.top = `${position.y - rect.height - 8}px`
      }
    }
  }, [position])

  const rowMenuItems: MenuItem[] = [
    {
      label: 'Add Row Above',
      action: 'addRowAbove',
      icon: <ArrowUp className="w-4 h-4" />,
    },
    {
      label: 'Add Row Below',
      action: 'addRowBelow',
      icon: <ArrowDown className="w-4 h-4" />,
    },
    {
      label: 'Delete Row',
      action: 'deleteRow',
      icon: <Trash2 className="w-4 h-4" />,
      disabled: isHeader,
    },
  ]

  const columnMenuItems: MenuItem[] = [
    {
      label: 'Add Column Left',
      action: 'addColumnLeft',
      icon: <ArrowLeft className="w-4 h-4" />,
    },
    {
      label: 'Add Column Right',
      action: 'addColumnRight',
      icon: <ArrowRight className="w-4 h-4" />,
    },
    {
      label: 'Delete Column',
      action: 'deleteColumn',
      icon: <Trash2 className="w-4 h-4" />,
    },
  ]

  const menuItems = type === 'row' ? rowMenuItems : columnMenuItems

  const handleItemClick = (item: MenuItem) => {
    if (item.disabled) return
    onAction(item.action)
    onClose()
  }

  const isDeleteAction = (action: TableMenuAction) =>
    action === 'deleteRow' || action === 'deleteColumn'

  return (
    <div
      ref={menuRef}
      className="maek-table-context-menu"
      style={{
        left: position.x,
        top: position.y,
      }}
    >
      {menuItems.map((item) => (
        <button
          key={item.action}
          className={`maek-table-menu-item ${item.disabled ? 'disabled' : ''} ${isDeleteAction(item.action) ? 'delete-action' : ''}`}
          onClick={() => handleItemClick(item)}
          disabled={item.disabled}
        >
          {item.icon}
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  )
}

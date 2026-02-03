// ExplorerContextMenu - Right-click context menu for file tree nodes (Liquid Glass)

import { useEffect, useRef, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { Copy, ClipboardPaste, Pencil, Trash2, FilePlus, FolderPlus } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import '../../styles/explorer.css'

export type ContextMenuActionId =
  | 'copy'
  | 'paste'
  | 'rename'
  | 'delete'
  | 'newFile'
  | 'newFolder'

interface MenuAction {
  id: ContextMenuActionId
  label: string
  icon: ReactElement
  shortcut: string
  disabled?: boolean
  destructive?: boolean
  separator?: boolean
}

interface ExplorerContextMenuProps {
  position: { x: number; y: number }
  isDir: boolean
  hasCopied: boolean
  onAction: (actionId: ContextMenuActionId) => void
  onClose: () => void
}

export function ExplorerContextMenu({
  position,
  isDir,
  hasCopied,
  onAction,
  onClose,
}: ExplorerContextMenuProps): ReactElement {
  const menuRef = useRef<HTMLDivElement>(null)

  // Close on outside click and Escape
  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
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

  // Viewport boundary adjustment
  useEffect(() => {
    if (menuRef.current) {
      const rect = menuRef.current.getBoundingClientRect()
      if (rect.right > window.innerWidth) {
        menuRef.current.style.left = `${position.x - rect.width}px`
      }
      if (rect.bottom > window.innerHeight) {
        menuRef.current.style.top = `${position.y - rect.height}px`
      }
    }
  }, [position])

  const actions: MenuAction[] = [
    ...(isDir
      ? [
          {
            id: 'newFile' as const,
            label: 'New File',
            icon: <FilePlus className="w-3.5 h-3.5" />,
            shortcut: '',
          },
          {
            id: 'newFolder' as const,
            label: 'New Folder',
            icon: <FolderPlus className="w-3.5 h-3.5" />,
            shortcut: '',
            separator: true,
          },
        ]
      : []),
    {
      id: 'copy',
      label: 'Copy',
      icon: <Copy className="w-3.5 h-3.5" />,
      shortcut: '⌘C',
    },
    {
      id: 'paste',
      label: 'Paste',
      icon: <ClipboardPaste className="w-3.5 h-3.5" />,
      shortcut: '⌘V',
      disabled: !hasCopied,
    },
    {
      id: 'rename',
      label: 'Rename',
      icon: <Pencil className="w-3.5 h-3.5" />,
      shortcut: 'Enter',
      separator: true,
    },
    {
      id: 'delete',
      label: 'Move to Trash',
      icon: <Trash2 className="w-3.5 h-3.5" />,
      shortcut: '⌘⌫',
      destructive: true,
    },
  ]

  const menu = (
    <div
      ref={menuRef}
      className="maek-explorer-context-menu"
      style={{ left: position.x, top: position.y }}
    >
      {actions.map((action) => (
        <div key={action.id}>
          {action.separator && <div className="maek-explorer-menu-separator" />}
          <button
            className={cn(
              'maek-explorer-menu-item',
              action.disabled && 'disabled',
              action.destructive && 'delete-action'
            )}
            onClick={() => {
              if (!action.disabled) {
                onAction(action.id)
                onClose()
              }
            }}
            disabled={action.disabled}
          >
            {action.icon}
            <span style={{ flex: 1 }}>{action.label}</span>
            {action.shortcut && (
              <span className="maek-explorer-menu-shortcut">{action.shortcut}</span>
            )}
          </button>
        </div>
      ))}
    </div>
  )

  return createPortal(menu, document.body)
}

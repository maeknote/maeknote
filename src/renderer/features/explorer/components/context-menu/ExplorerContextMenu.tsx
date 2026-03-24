// ExplorerContextMenu - Right-click context menu for file tree nodes (Liquid Glass)

import type { ReactElement } from 'react'
import {
  Copy,
  ClipboardPaste,
  Pencil,
  Trash2,
  FilePlus,
  FolderPlus,
  ExternalLink
} from 'lucide-react'
import { FloatingMenu, MenuItem, MenuSeparator } from '@renderer/shared/components'

export type ContextMenuActionId =
  | 'copy'
  | 'paste'
  | 'rename'
  | 'delete'
  | 'newFile'
  | 'newFolder'
  | 'openInNewWindow'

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
  isRoot?: boolean
  hasCopied: boolean
  onAction: (actionId: ContextMenuActionId) => void
  onClose: () => void
}

export function ExplorerContextMenu({
  position,
  isDir,
  isRoot = false,
  hasCopied,
  onAction,
  onClose
}: ExplorerContextMenuProps): ReactElement {
  const actions: MenuAction[] = isRoot
    ? [
        {
          id: 'newFile' as const,
          label: 'New File',
          icon: <FilePlus className="w-3.5 h-3.5" />,
          shortcut: ''
        },
        {
          id: 'newFolder' as const,
          label: 'New Folder',
          icon: <FolderPlus className="w-3.5 h-3.5" />,
          shortcut: '',
          separator: true
        },
        {
          id: 'paste' as const,
          label: 'Paste',
          icon: <ClipboardPaste className="w-3.5 h-3.5" />,
          shortcut: '⌘V',
          disabled: !hasCopied
        }
      ]
    : [
        ...(isDir
          ? [
              {
                id: 'newFile' as const,
                label: 'New File',
                icon: <FilePlus className="w-3.5 h-3.5" />,
                shortcut: ''
              },
              {
                id: 'newFolder' as const,
                label: 'New Folder',
                icon: <FolderPlus className="w-3.5 h-3.5" />,
                shortcut: '',
                separator: true
              }
            ]
          : []),
        {
          id: 'copy',
          label: 'Copy',
          icon: <Copy className="w-3.5 h-3.5" />,
          shortcut: '⌘C'
        },
        {
          id: 'paste',
          label: 'Paste',
          icon: <ClipboardPaste className="w-3.5 h-3.5" />,
          shortcut: '⌘V',
          disabled: !hasCopied
        },
        {
          id: 'openInNewWindow',
          label: 'Open in New Window',
          icon: <ExternalLink className="w-3.5 h-3.5" />,
          shortcut: ''
        },
        {
          id: 'rename',
          label: 'Rename',
          icon: <Pencil className="w-3.5 h-3.5" />,
          shortcut: 'Enter',
          separator: true
        },
        {
          id: 'delete',
          label: 'Move to Trash',
          icon: <Trash2 className="w-3.5 h-3.5" />,
          shortcut: '⌘⌫',
          destructive: true
        }
      ]

  return (
    <FloatingMenu isOpen={true} position={position} onClose={onClose} offset={0}>
      {actions.map((action) => (
        <div key={action.id}>
          {action.separator && <MenuSeparator />}
          <MenuItem
            icon={action.icon}
            label={action.label}
            shortcut={action.shortcut || undefined}
            disabled={action.disabled}
            destructive={action.destructive}
            onClick={() => {
              onAction(action.id)
              onClose()
            }}
          />
        </div>
      ))}
    </FloatingMenu>
  )
}

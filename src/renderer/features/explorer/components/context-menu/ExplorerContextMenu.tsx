// ExplorerContextMenu - Right-click context menu for file tree nodes (Liquid Glass)

import type { ReactElement } from 'react'
import {
  Copy,
  ClipboardPaste,
  Pencil,
  Trash2,
  FilePlus,
  FolderPlus,
  ExternalLink,
  Palette,
  Table,
  FolderOpen,
  Star,
  StarOff
} from 'lucide-react'
import { FloatingMenu, MenuItem, MenuSeparator } from '@renderer/shared/components'
import { DatabaseContextMenuItem } from '../DatabaseTypeSubmenu'
import { FolderCustomizeSubmenu } from '../FolderCustomizeSubmenu'
import type { DatabaseViewType, FolderAppearance } from '@shared/types'

export type ContextMenuActionId =
  | 'duplicate'
  | 'reveal'
  | 'copy'
  | 'paste'
  | 'rename'
  | 'delete'
  | 'newFile'
  | 'newFolder'
  | 'newDatabase'
  | 'deleteDatabase'
  | 'browseAsFolder'
  | 'openInNewWindow'
  | 'customizeFolder'
  | 'toggleFavorite'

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
  /** True if the target node is a registered database folder (leaf in the tree). */
  isDatabase?: boolean
  /** True if the note-like folder is currently in browse-as-folder mode. */
  isBrowsingAsFolder?: boolean
  isRoot?: boolean
  /** True if the target is already in Favorites. */
  isFavorite?: boolean
  hasCopied: boolean
  onAction: (actionId: ContextMenuActionId) => void
  onCreateDatabase?: (viewType: DatabaseViewType) => void
  folderName?: string
  folderAppearance?: FolderAppearance | null
  onSaveFolderAppearance?: (appearance: FolderAppearance) => Promise<boolean>
  onResetFolderAppearance?: () => Promise<boolean>
  onClose: () => void
}

export function ExplorerContextMenu({
  position,
  isDir,
  isDatabase = false,
  isBrowsingAsFolder = false,
  isRoot = false,
  isFavorite = false,
  hasCopied,
  onAction,
  onCreateDatabase,
  folderName,
  folderAppearance = null,
  onSaveFolderAppearance,
  onResetFolderAppearance,
  onClose
}: ExplorerContextMenuProps): ReactElement {
  let actions: MenuAction[]

  const favoriteAction: MenuAction = {
    id: 'toggleFavorite',
    label: isFavorite ? 'Remove from Favorites' : 'Add to Favorites',
    icon: isFavorite ? <StarOff className="w-3.5 h-3.5" /> : <Star className="w-3.5 h-3.5" />,
    shortcut: ''
  }

  const revealAction: MenuAction = {
    id: 'reveal',
    label: 'Reveal in Finder',
    icon: <FolderOpen className="w-3.5 h-3.5" />,
    shortcut: ''
  }

  const duplicateAction: MenuAction = {
    id: 'duplicate',
    label: 'Duplicate',
    icon: <Copy className="w-3.5 h-3.5" />,
    shortcut: '⌘D'
  }

  if (isDatabase) {
    // Database folders are treated as single notes in the tree.
    actions = [
      {
        id: 'browseAsFolder',
        label: isBrowsingAsFolder ? 'View as Database' : 'Browse as Folder',
        icon: isBrowsingAsFolder ? (
          <Table className="w-3.5 h-3.5" />
        ) : (
          <FolderOpen className="w-3.5 h-3.5" />
        ),
        shortcut: ''
      },
      favoriteAction,
      { ...revealAction, separator: true },
      duplicateAction,
      {
        id: 'rename',
        label: 'Rename Database',
        icon: <Pencil className="w-3.5 h-3.5" />,
        shortcut: 'Enter',
        separator: true
      },
      {
        id: 'deleteDatabase',
        label: 'Delete Database',
        icon: <Trash2 className="w-3.5 h-3.5" />,
        shortcut: '',
        destructive: true
      }
    ]
  } else if (isRoot) {
    actions = [
      {
        id: 'newFile',
        label: 'New Note',
        icon: <FilePlus className="w-3.5 h-3.5" />,
        shortcut: ''
      },
      {
        id: 'newDatabase',
        label: 'New Database',
        icon: <Table className="w-3.5 h-3.5" />,
        shortcut: ''
      },
      {
        id: 'newFolder',
        label: 'New Folder',
        icon: <FolderPlus className="w-3.5 h-3.5" />,
        shortcut: ''
      },
      {
        id: 'paste',
        label: 'Paste',
        icon: <ClipboardPaste className="w-3.5 h-3.5" />,
        shortcut: '⌘V',
        disabled: !hasCopied,
        separator: true
      }
    ]
  } else {
    actions = [
      ...(isDir
        ? [
            {
              id: 'newFile' as const,
              label: 'New Note',
              icon: <FilePlus className="w-3.5 h-3.5" />,
              shortcut: ''
            },
            {
              id: 'newDatabase' as const,
              label: 'New Database',
              icon: <Table className="w-3.5 h-3.5" />,
              shortcut: ''
            },
            {
              id: 'newFolder' as const,
              label: 'New Folder',
              icon: <FolderPlus className="w-3.5 h-3.5" />,
              shortcut: ''
            }
          ]
        : []),
      {
        id: 'openInNewWindow',
        label: 'Open in New Window',
        icon: <ExternalLink className="w-3.5 h-3.5" />,
        shortcut: '',
        separator: isDir
      },
      revealAction,
      { ...favoriteAction, separator: true },
      ...(isDir
        ? [
            {
              id: 'customizeFolder' as const,
              label: 'Customize Folder...',
              icon: <Palette className="w-3.5 h-3.5" />,
              shortcut: ''
            }
          ]
        : []),
      {
        id: 'copy',
        label: 'Copy',
        icon: <Copy className="w-3.5 h-3.5" />,
        shortcut: '⌘C',
        separator: true
      },
      duplicateAction,
      {
        id: 'paste',
        label: 'Paste',
        icon: <ClipboardPaste className="w-3.5 h-3.5" />,
        shortcut: '⌘V',
        disabled: !hasCopied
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
  }

  const handleDatabaseTypeSelect = (type: DatabaseViewType): void => {
    if (onCreateDatabase) {
      onCreateDatabase(type)
    } else {
      onAction('newDatabase')
    }
    onClose()
  }

  return (
    <FloatingMenu isOpen={true} position={position} onClose={onClose} offset={0}>
      {actions.map((action) => (
        <div key={action.id}>
          {action.separator && <MenuSeparator />}
          {action.id === 'newDatabase' ? (
            <DatabaseContextMenuItem
              icon={action.icon}
              label={action.label}
              onSelect={handleDatabaseTypeSelect}
            />
          ) : action.id === 'customizeFolder' &&
            folderName &&
            onSaveFolderAppearance &&
            onResetFolderAppearance ? (
            <FolderCustomizeSubmenu
              folderName={folderName}
              appearance={folderAppearance}
              onSave={onSaveFolderAppearance}
              onReset={onResetFolderAppearance}
              onClose={onClose}
            />
          ) : (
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
          )}
        </div>
      ))}
    </FloatingMenu>
  )
}

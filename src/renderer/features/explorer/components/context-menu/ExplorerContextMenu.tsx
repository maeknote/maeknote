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
  FolderCog,
  AudioLines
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
  | 'newMeetingNote'
  | 'deleteDatabase'
  | 'browseAsFolder'
  | 'openInNewWindow'
  | 'customizeFolder'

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
  /** True if the target node is a meeting folder (leaf in the tree). */
  isMeeting?: boolean
  /** True if the note-like folder is currently in browse-as-folder mode. */
  isBrowsingAsFolder?: boolean
  /** True for the workspace-scoped .maek settings folder. */
  isWorkspaceSettings?: boolean
  workspaceSettingsLabel?: string
  isRoot?: boolean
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
  isMeeting = false,
  isBrowsingAsFolder = false,
  isWorkspaceSettings = false,
  workspaceSettingsLabel = 'Workspace Settings',
  isRoot = false,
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

  if (isWorkspaceSettings) {
    actions = [
      {
        id: 'browseAsFolder',
        label: isBrowsingAsFolder ? `View as ${workspaceSettingsLabel}` : 'Browse as Folder',
        icon: isBrowsingAsFolder ? (
          <FolderCog className="w-3.5 h-3.5" />
        ) : (
          <FolderOpen className="w-3.5 h-3.5" />
        ),
        shortcut: ''
      },
      {
        id: 'copy',
        label: 'Copy',
        icon: <Copy className="w-3.5 h-3.5" />,
        shortcut: '⌘C',
        separator: true
      },
      {
        id: 'openInNewWindow',
        label: 'Open in New Window',
        icon: <ExternalLink className="w-3.5 h-3.5" />,
        shortcut: ''
      }
    ]
  } else if (isDatabase || isMeeting) {
    const leafLabel = isMeeting ? 'Meeting Note' : 'Database'
    const LeafIcon = isMeeting ? AudioLines : Table
    // Dedicated menu for note-like folders — they are treated as single notes in the tree.
    actions = [
      {
        id: 'browseAsFolder',
        label: isBrowsingAsFolder ? `View as ${leafLabel}` : 'Browse as Folder',
        icon: isBrowsingAsFolder ? (
          <LeafIcon className="w-3.5 h-3.5" />
        ) : (
          <FolderOpen className="w-3.5 h-3.5" />
        ),
        shortcut: ''
      },
      {
        id: 'rename',
        label: `Rename ${leafLabel}`,
        icon: <Pencil className="w-3.5 h-3.5" />,
        shortcut: 'Enter',
        separator: true
      },
      {
        id: isMeeting ? 'delete' : 'deleteDatabase',
        label: isMeeting ? 'Move to Trash' : 'Delete Database',
        icon: <Trash2 className="w-3.5 h-3.5" />,
        shortcut: '',
        destructive: true
      }
    ]
  } else if (isRoot) {
    actions = [
      {
        id: 'newFile',
        label: 'New File',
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
        id: 'newMeetingNote',
        label: 'New Meeting Note',
        icon: <AudioLines className="w-3.5 h-3.5" />,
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
              label: 'New File',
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
              id: 'newMeetingNote' as const,
              label: 'New Meeting Note',
              icon: <AudioLines className="w-3.5 h-3.5" />,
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
        id: 'copy',
        label: 'Copy',
        icon: <Copy className="w-3.5 h-3.5" />,
        shortcut: '⌘C',
        separator: isDir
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

  if (!isRoot) {
    actions.push({
      id: 'reveal',
      label: 'Reveal in Finder',
      icon: <FolderOpen className="w-3.5 h-3.5" />,
      shortcut: ''
    })
    if (!isWorkspaceSettings)
      actions.push({
        id: 'duplicate',
        label: 'Duplicate',
        icon: <Copy className="w-3.5 h-3.5" />,
        shortcut: '⌘D'
      })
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

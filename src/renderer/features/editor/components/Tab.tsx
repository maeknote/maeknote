import { useCallback, type DragEvent, type MouseEvent, type ReactElement } from 'react'
import { X, Circle, AudioLines, Table, type LucideIcon } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { AiProviderLogo } from '@renderer/shared/components'
import { useTabStore } from '../stores/tabStore'
import { getFileIcon } from '../utils/fileIcons'
import type { TabItem } from '../types'
import { getDisplayName } from '../utils/displayName'
import { isTabDirty } from '../utils/frontmatter'
import { getWorkspaceSettingsDefinitionByDirName } from '../../explorer/utils/workspaceSettings'

interface TabProps {
  tab: TabItem
  isActive: boolean
  showParentName: boolean
  onDragStart: (e: DragEvent, tabId: string) => void
  onDragEnd: () => void
  onContextMenu?: (e: MouseEvent, tabId: string) => void
}

const noDragStyle = { WebkitAppRegion: 'no-drag' } as React.CSSProperties

export function Tab({
  tab,
  isActive,
  showParentName,
  onDragStart,
  onDragEnd,
  onContextMenu
}: TabProps): ReactElement {
  const { setActiveTab, closeTab, pinTab } = useTabStore()
  const isDirty = isTabDirty(tab)
  const isDatabase = tab.viewKind === 'database'
  const isMeeting = tab.viewKind === 'meeting'
  const isWorkspaceSettings = tab.viewKind === 'workspace-settings'
  const workspaceSettingsDirName = tab.id.split('/').pop() ?? tab.name
  const workspaceSettingsLogoProvider =
    getWorkspaceSettingsDefinitionByDirName(workspaceSettingsDirName)?.logoProviderId
  const { icon: FileIcon, color: iconColor }: { icon: LucideIcon | null; color: string } =
    isWorkspaceSettings
      ? { icon: null, color: '#6B7280' }
      : isMeeting
        ? { icon: AudioLines, color: '#C2410C' }
        : isDatabase
          ? { icon: Table, color: '#6B7280' }
          : getFileIcon(tab.name)

  const handleClick = useCallback(() => {
    setActiveTab(tab.id)
  }, [setActiveTab, tab.id])

  const handleClose = useCallback(
    (e: MouseEvent) => {
      e.stopPropagation()
      closeTab(tab.id)
    },
    [closeTab, tab.id]
  )

  // Middle click to close
  const handleAuxClick = useCallback(
    (e: MouseEvent) => {
      if (e.button === 1) {
        e.preventDefault()
        closeTab(tab.id)
      }
    },
    [closeTab, tab.id]
  )

  // Double click to pin preview tab
  const handleDoubleClick = useCallback(() => {
    if (tab.isEphemeral) {
      pinTab(tab.id)
    }
  }, [pinTab, tab.id, tab.isEphemeral])

  return (
    <div
      data-tab-id={tab.id}
      className={cn(
        'group relative flex items-center gap-1.5 px-3 h-[34px] cursor-default select-none shrink-0',
        'transition-colors duration-150',
        isActive && [
          'bg-surface',
          'rounded-t-md border-t border-x border-border-gray',
          'text-text-main',
          'z-10'
        ],
        !isActive && [
          'text-muted-text hover:text-text-main',
          'hover:bg-surface-overlay',
          'rounded-t-sm'
        ]
      )}
      style={noDragStyle}
      onClick={handleClick}
      onAuxClick={handleAuxClick}
      onContextMenu={(e) => onContextMenu?.(e, tab.id)}
      onDoubleClick={handleDoubleClick}
      draggable
      onDragStart={(e) => onDragStart(e, tab.id)}
      onDragEnd={onDragEnd}
    >
      {FileIcon && (
        <FileIcon
          className="w-3.5 h-3.5 shrink-0"
          style={{ color: isActive ? iconColor : undefined }}
        />
      )}
      {isWorkspaceSettings && workspaceSettingsLogoProvider && (
        <AiProviderLogo providerId={workspaceSettingsLogoProvider} size={14} className="shrink-0" />
      )}

      {/* File name */}
      <span className={cn('text-xs font-medium whitespace-nowrap', tab.isEphemeral && 'italic')}>
        {getDisplayName(tab.name)}
      </span>

      {/* Parent folder name (disambiguation) */}
      {showParentName && (
        <span className="text-[10px] text-muted-text whitespace-nowrap">{tab.parentName}</span>
      )}

      {/* Dirty dot or Close button */}
      <div className="w-4 h-4 flex items-center justify-center shrink-0 ml-0.5">
        {isDirty ? (
          <>
            {/* Show dot by default, X on hover */}
            <Circle className="w-2 h-2 fill-muted-text text-muted-text group-hover:hidden" />
            <button
              onClick={handleClose}
              className="hidden group-hover:flex items-center justify-center w-4 h-4 rounded-full hover:bg-surface-overlay-strong"
            >
              <X className="w-3 h-3" />
            </button>
          </>
        ) : (
          <button
            onClick={handleClose}
            className="flex items-center justify-center w-4 h-4 rounded-full opacity-0 group-hover:opacity-100 hover:bg-surface-overlay-strong transition-opacity"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>
    </div>
  )
}

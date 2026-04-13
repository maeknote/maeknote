import { useCallback, type MouseEvent, type DragEvent } from 'react'
import { X, Circle, Table } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useTabStore } from '../stores/tabStore'
import { getFileIcon } from '../utils/fileIcons'
import type { TabItem } from '../types'
import { getDisplayName } from '../utils/displayName'
import { isTabDirty } from '../utils/frontmatter'

interface TabProps {
  tab: TabItem
  isActive: boolean
  showParentName: boolean
  index: number
  onDragStart: (e: DragEvent, index: number) => void
  onDragOver: (e: DragEvent, index: number) => void
  onDragEnd: () => void
  onDrop: (e: DragEvent) => void
}

const noDragStyle = { WebkitAppRegion: 'no-drag' } as React.CSSProperties

export function Tab({
  tab,
  isActive,
  showParentName,
  index,
  onDragStart,
  onDragOver,
  onDragEnd,
  onDrop,
}: TabProps) {
  const { setActiveTab, closeTab, pinTab } = useTabStore()
  const isDirty = isTabDirty(tab)
  const isDatabase = tab.viewKind === 'database'
  const { icon: FileIcon, color: iconColor } = isDatabase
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
      className={cn(
        'group relative flex items-center gap-1.5 px-3 h-[34px] cursor-default select-none shrink-0',
        'transition-colors duration-150',
        isActive && [
          'bg-surface',
          'rounded-t-md border-t border-x border-border-gray',
          'text-text-main',
          'z-10',
        ],
        !isActive && [
          'text-muted-text hover:text-text-main',
          'hover:bg-surface-overlay',
          'rounded-t-sm',
        ]
      )}
      style={noDragStyle}
      onClick={handleClick}
      onAuxClick={handleAuxClick}
      onDoubleClick={handleDoubleClick}
      draggable
      onDragStart={(e) => onDragStart(e, index)}
      onDragOver={(e) => onDragOver(e, index)}
      onDragEnd={onDragEnd}
      onDrop={onDrop}
    >
      {/* File icon */}
      <FileIcon
        className="w-3.5 h-3.5 shrink-0"
        style={{ color: isActive ? iconColor : undefined }}
      />

      {/* File name */}
        <span
        className={cn(
          'text-xs font-medium whitespace-nowrap',
          tab.isEphemeral && 'italic'
        )}
      >
        {getDisplayName(tab.name)}
      </span>

      {/* Parent folder name (disambiguation) */}
      {showParentName && (
        <span className="text-[10px] text-muted-text whitespace-nowrap">
          {tab.parentName}
        </span>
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

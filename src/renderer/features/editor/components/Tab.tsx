import { useCallback, type DragEvent, type MouseEvent, type ReactElement } from 'react'
import { AlertTriangle, X } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { AiProviderLogo, FileNameLabel, useToast } from '@renderer/shared/components'
import { useTabStore } from '../stores/tabStore'
import type { TabItem } from '../types'
import { isTabDirty } from '../utils/frontmatter'
import { closeTabAfterSave, describeUnsavedOutcome } from '../services/tabSaveService'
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
  const { setActiveTab, pinTab } = useTabStore()
  const { showToast } = useToast()
  const isDirty = isTabDirty(tab)
  const saveProblem =
    tab.saveState?.status === 'conflict' || tab.saveState?.status === 'error' ? tab.saveState : null

  const closeTab = useCallback(
    (id: string) => {
      void closeTabAfterSave(id).then((closed) => {
        if (closed) return
        const status = useTabStore.getState().tabs.find((t) => t.id === id)?.saveState?.status
        showToast(describeUnsavedOutcome(status === 'conflict' ? 'conflict' : 'error'), 'error')
      })
    },
    [showToast]
  )
  const isDatabase = tab.viewKind === 'database'
  const isMeeting = tab.viewKind === 'meeting'
  const isWorkspaceSettings = tab.viewKind === 'workspace-settings'
  const workspaceSettingsDirName = tab.id.split('/').pop() ?? tab.name
  const workspaceSettingsLogoProvider =
    getWorkspaceSettingsDefinitionByDirName(workspaceSettingsDirName)?.logoProviderId
  const typeLabel = isDatabase ? 'Database' : isMeeting ? 'Meeting' : undefined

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

  // Same pill as a sidebar tree row: tinted when active, overlay on hover.
  return (
    <div
      data-tab-id={tab.id}
      className={cn(
        'group relative flex items-center gap-1.5 h-7 px-2 rounded-md max-w-[240px]',
        'cursor-default select-none shrink-0 text-sm transition-colors',
        isActive ? 'bg-maek-red/10 text-maek-red' : 'text-neutral-ink hover:bg-surface-overlay'
      )}
      style={noDragStyle}
      title={saveProblem?.message ? `${tab.name} — ${saveProblem.message}` : tab.name}
      onClick={handleClick}
      onAuxClick={handleAuxClick}
      onContextMenu={(e) => onContextMenu?.(e, tab.id)}
      onDoubleClick={handleDoubleClick}
      draggable
      onDragStart={(e) => onDragStart(e, tab.id)}
      onDragEnd={onDragEnd}
    >
      {isWorkspaceSettings && workspaceSettingsLogoProvider && (
        <AiProviderLogo providerId={workspaceSettingsLogoProvider} size={14} className="shrink-0" />
      )}

      {saveProblem && (
        <AlertTriangle
          size={12}
          aria-label={saveProblem.status === 'conflict' ? 'Save conflict' : 'Save failed'}
          className="shrink-0 text-amber-600 dark:text-amber-400"
        />
      )}

      {/* File name */}
      <FileNameLabel
        fileName={tab.name}
        typeLabel={typeLabel}
        title={tab.name}
        className={cn('min-w-0 whitespace-nowrap', tab.isEphemeral && 'italic')}
      />

      {/* Parent folder name (disambiguation) */}
      {showParentName && (
        <span className="shrink-0 text-[10px] text-muted-text whitespace-nowrap">
          {tab.parentName}
        </span>
      )}

      {/* Dirty dot or Close button */}
      <div className="w-5 h-5 flex items-center justify-center shrink-0">
        {isDirty ? (
          <>
            {/* Show dot by default, X on hover */}
            <span
              aria-hidden
              className="w-2 h-2 rounded-full bg-[var(--color-maek-red)] group-hover:hidden"
            />
            <button
              onClick={handleClose}
              className="hidden group-hover:flex w-5 h-5 rounded items-center justify-center hover:bg-surface-overlay-strong"
              aria-label="Close tab"
            >
              <X size={13} />
            </button>
          </>
        ) : (
          <button
            onClick={handleClose}
            className="w-5 h-5 rounded flex items-center justify-center hover:bg-surface-overlay-strong opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
            aria-label="Close tab"
          >
            <X size={13} />
          </button>
        )}
      </div>
    </div>
  )
}

import {
  createElement,
  useCallback,
  useMemo,
  type DragEvent,
  type MouseEvent,
  type ReactElement
} from 'react'
import { AlertTriangle, X } from 'lucide-react'
import { matchPreset, paneOrder } from '@shared/layoutTree'
import { usePaneDragStore } from '@renderer/shared/stores/paneDragStore'
import { splitLayoutIcon } from '../utils/splitLayoutOptions'
import { cn } from '@renderer/lib/utils'
import { FileNameLabel, useToast } from '@renderer/shared/components'
import { useTabStore } from '../stores/tabStore'
import type { TabItem } from '../types'
import { isTabDirty } from '../utils/frontmatter'
import { activateView, closeView } from '../services/viewGroupService'
import { describeUnsavedOutcome } from '../services/tabSaveService'

interface TabProps {
  tab: TabItem
  isActive: boolean
  showParentName: boolean
  /** Hide the right divider, e.g. on the active tab and the tab just before it. */
  hideDivider?: boolean
  onDragStart: (e: DragEvent, tabId: string) => void
  onDragEnd: () => void
  onContextMenu?: (e: MouseEvent, tabId: string) => void
}

const noDragStyle = { WebkitAppRegion: 'no-drag' } as React.CSSProperties

export function Tab({
  tab,
  isActive,
  showParentName,
  hideDivider = false,
  onDragStart,
  onDragEnd,
  onContextMenu
}: TabProps): ReactElement {
  const { pinTab } = useTabStore()
  const view = useTabStore((state) => state.viewGroups.find((item) => item.id === tab.id))
  const documents = useTabStore((state) => state.tabs)
  // Labels follow reading order: left to right, then top to bottom.
  const ordered = useMemo(
    () =>
      view ? paneOrder(view.tree).flatMap((id) => view.panes.filter((pane) => pane.id === id)) : [],
    [view]
  )
  const members = useMemo(
    () => ordered.flatMap((pane) => documents.filter((item) => item.id === pane.activeTabId)),
    [ordered, documents]
  )
  const Icon =
    view && view.panes.length > 1
      ? createElement(splitLayoutIcon(matchPreset(view.tree)), {
          size: 12,
          'aria-hidden': true,
          className: 'shrink-0 mr-0.5'
        })
      : null
  const dragSource = usePaneDragStore((state) =>
    state.session?.source.kind === 'view' ? state.session.source.single?.viewId : undefined
  )
  const leaving = usePaneDragStore((state) => state.leavingViewId === tab.id)
  const { showToast } = useToast()
  const isDirty = members.some(isTabDirty)
  const saveProblem = members.find(
    (member) => member.saveState?.status === 'conflict' || member.saveState?.status === 'error'
  )?.saveState
  const isDeleted = tab.saveState?.conflict === 'deleted'

  const closeTab = useCallback(
    (id: string) => {
      void closeView(id).then((closed) => {
        if (closed) return
        const status = useTabStore.getState().tabs.find((t) => t.id === id)?.saveState?.status
        showToast(describeUnsavedOutcome(status === 'conflict' ? 'conflict' : 'error'), 'error')
      })
    },
    [showToast]
  )
  const isDatabase = tab.viewKind === 'database'
  const typeLabel = isDatabase ? 'Database' : undefined

  const handleClick = useCallback(() => {
    void activateView(tab.id)
  }, [tab.id])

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
      members.forEach((member) => pinTab(member.id))
    }
  }, [pinTab, members, tab.isEphemeral])

  // Straight tab: full bar height with a short divider on the right, inset from
  // the top and bottom. The divider is hidden next to the active tab, which is
  // a flat white fill (the document background) with no border.
  return (
    <div
      data-tab-id={tab.id}
      role="tab"
      aria-selected={isActive}
      aria-label={members.map((member) => member.name).join(', ')}
      tabIndex={isActive ? 0 : -1}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault()
          const views = useTabStore.getState().viewGroups
          const index = views.findIndex((item) => item.id === tab.id)
          const target =
            views[(index + (event.key === 'ArrowRight' ? 1 : -1) + views.length) % views.length]
          if (target)
            void activateView(target.id).then(() =>
              requestAnimationFrame(() =>
                document.querySelector<HTMLElement>(`[data-tab-id="${target.id}"]`)?.focus()
              )
            )
        }
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          handleClick()
        }
      }}
      className={cn(
        'group relative flex h-full items-center gap-1 pl-2.5 pr-1',
        Icon ? 'max-w-[280px]' : 'max-w-[200px]',
        'cursor-default select-none shrink-0 text-xs transition-colors',
        !hideDivider &&
          'after:pointer-events-none after:absolute after:right-0 after:inset-y-[12px] after:w-[1.5px] after:bg-[var(--color-border-subtle)]',
        isActive
          ? 'bg-surface text-neutral-ink'
          : 'text-muted-text hover:bg-surface-overlay hover:text-neutral-ink'
      )}
      style={noDragStyle}
      title={
        isDeleted
          ? 'Deleted'
          : saveProblem?.message
            ? `${tab.name} — ${saveProblem.message}`
            : members.map((member) => member.name).join(' | ')
      }
      onClick={handleClick}
      onAuxClick={handleAuxClick}
      onContextMenu={(e) => onContextMenu?.(e, tab.id)}
      onDoubleClick={handleDoubleClick}
      data-pane-drag-source={dragSource === tab.id || undefined}
      data-pane-drag-leaving={leaving || undefined}
      draggable
      onDragStart={(e) => onDragStart(e, tab.id)}
      onDragEnd={onDragEnd}
    >
      {saveProblem && (
        <AlertTriangle
          size={12}
          aria-label={saveProblem.status === 'conflict' ? 'Save conflict' : 'Save failed'}
          className="shrink-0 text-amber-600 dark:text-amber-400"
        />
      )}

      {Icon}
      {/* File name */}
      <FileNameLabel
        fileName={tab.name}
        typeLabel={typeLabel}
        title={tab.name}
        className={cn(
          'min-w-0 whitespace-nowrap',
          tab.isEphemeral && 'italic',
          isDeleted && 'line-through text-muted-text'
        )}
      />

      {Icon &&
        (view?.panes.length === 2 ? (
          <>
            <span className="shrink-0 text-muted-text">│</span>
            {ordered[1]?.activeTabId && members[1] ? (
              <FileNameLabel fileName={members[1].name} className="min-w-0 whitespace-nowrap" />
            ) : (
              <span className="truncate text-muted-text">Empty pane</span>
            )}
          </>
        ) : members.length > 1 ? (
          <span className="shrink-0 text-xs">+{members.length - 1}</span>
        ) : null)}
      {/* Parent folder name (disambiguation) */}
      {showParentName && (
        <span className="shrink-0 text-[10px] text-muted-text whitespace-nowrap">
          {tab.parentName}
        </span>
      )}

      {/* Dirty dot or Close button */}
      <div className="w-4 h-4 flex items-center justify-center shrink-0">
        {isDirty ? (
          <>
            {/* Show dot by default, X on hover */}
            <span
              aria-hidden
              className="w-1.5 h-1.5 rounded-full bg-[var(--color-maek-red)] group-hover:hidden"
            />
            <button
              onClick={handleClose}
              className="hidden group-hover:flex w-4 h-4 rounded items-center justify-center hover:bg-surface-overlay-strong"
              aria-label="Close tab"
            >
              <X size={12} />
            </button>
          </>
        ) : (
          <button
            onClick={handleClose}
            className={cn(
              'w-4 h-4 rounded flex items-center justify-center hover:bg-surface-overlay-strong transition-opacity',
              isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
            )}
            aria-label="Close tab"
          >
            <X size={12} />
          </button>
        )}
      </div>
    </div>
  )
}

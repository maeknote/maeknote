import {
  useCallback,
  useEffect,
  forwardRef,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
  type ReactElement
} from 'react'
import {
  ChevronDown,
  ChevronRight,
  Check,
  Columns2,
  Columns3,
  FolderKanban,
  Grid2X2,
  MoveRight,
  Pencil,
  Plus,
  Rows2,
  Rows3,
  Square,
  Ungroup
} from 'lucide-react'
import { FloatingMenu, MenuItem, MenuSeparator, PanelIcon } from '@renderer/shared/components'
import { cn } from '@renderer/lib/utils'
import {
  useTabs,
  useActiveTabId,
  useDuplicateNames,
  useSplitLayout,
  useTabGroups,
  useTabStore
} from '../stores/tabStore'
import { useAutoSaveStore } from '../hooks/useAutoSave'
import { Tab } from './Tab'
import { NewNoteMenu } from './NewNoteMenu'
import { FilePicker } from './FilePicker'
import { createNewNote } from '../utils/createNewNote'
import type { EditorSplitLayout, TabGroup, TabItem } from '../types'

interface TabBarProps {
  isLeftCollapsed: boolean
  isRightCollapsed: boolean
  toggleLeft: () => void
  toggleRight: () => void
}

const noDragStyle = { WebkitAppRegion: 'no-drag' } as React.CSSProperties
const GROUP_DROP_CENTER_RATIO = 0.28
const TAB_GROUP_COLOR_OPTIONS = [
  { label: 'Red', value: '#C04E3E' },
  { label: 'Gray', value: '#6B7280' },
  { label: 'Blue', value: '#2563EB' },
  { label: 'Green', value: '#059669' },
  { label: 'Amber', value: '#D97706' },
  { label: 'Purple', value: '#7C3AED' }
]

type TabDropIntent =
  | { type: 'insert'; position: number }
  | { type: 'group-tab'; tabId: string }
  | { type: 'group-existing'; groupId: string }

export function TabBar({
  isLeftCollapsed,
  isRightCollapsed,
  toggleLeft,
  toggleRight
}: TabBarProps): ReactElement {
  const allTabs = useTabs()
  const tabs = useMemo(() => allTabs.filter((t) => !t.isPopup), [allTabs])
  const activeTabId = useActiveTabId()
  const splitLayout = useSplitLayout()
  const duplicateNames = useDuplicateNames()
  const tabGroups = useTabGroups()

  // Drag & Drop state
  const [dragTabId, setDragTabId] = useState<string | null>(null)
  const [dropIntent, setDropIntent] = useState<TabDropIntent | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  // New note menu & file picker state
  const [showMenu, setShowMenu] = useState(false)
  const [showFilePicker, setShowFilePicker] = useState(false)
  const plusButtonRef = useRef<HTMLButtonElement>(null)
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; tabId: string } | null>(null)
  const [groupEditMenu, setGroupEditMenu] = useState<{
    x: number
    y: number
    groupId: string
  } | null>(null)
  const splitButtonRef = useRef<HTMLButtonElement>(null)
  const [splitMenuPosition, setSplitMenuPosition] = useState<{ x: number; y: number } | null>(null)

  const groupByTabId = useMemo(() => {
    const map = new Map<string, TabGroup>()
    for (const group of tabGroups) {
      for (const tabId of group.tabIds) map.set(tabId, group)
    }
    return map
  }, [tabGroups])

  const dragIndex = useMemo(
    () => (dragTabId === null ? -1 : tabs.findIndex((t) => t.id === dragTabId)),
    [dragTabId, tabs]
  )
  const dropPosition = dropIntent?.type === 'insert' ? dropIntent.position : null
  const dropTargetTabId = dropIntent?.type === 'group-tab' ? dropIntent.tabId : null
  const dropTargetGroupId = dropIntent?.type === 'group-existing' ? dropIntent.groupId : null

  const handleDragStart = useCallback((e: DragEvent, tabId: string) => {
    setDragTabId(tabId)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', tabId)
  }, [])

  const handleDragEnd = useCallback(() => {
    setDragTabId(null)
    setDropIntent(null)
  }, [])

  const computeDropPosition = useCallback((clientX: number): number => {
    const container = scrollRef.current
    if (!container) return 0
    const tabEls = container.querySelectorAll<HTMLElement>('[data-tab-id]')
    if (tabEls.length === 0) return 0
    for (let i = 0; i < tabEls.length; i++) {
      const rect = tabEls[i].getBoundingClientRect()
      if (clientX < rect.left + rect.width / 2) return i
    }
    return tabEls.length
  }, [])

  const moveTabToVisiblePosition = useCallback(
    (tabId: string, position: number): void => {
      const allTabs = useTabStore.getState().tabs
      const fromStoreIndex = allTabs.findIndex((t) => t.id === tabId)
      if (fromStoreIndex < 0) return

      let toStoreIndex: number
      if (position >= tabs.length) {
        const lastVisibleId = tabs[tabs.length - 1]?.id
        const lastStoreIdx = lastVisibleId ? allTabs.findIndex((t) => t.id === lastVisibleId) : -1
        toStoreIndex = lastStoreIdx + 1
      } else {
        const targetId = tabs[position].id
        toStoreIndex = allTabs.findIndex((t) => t.id === targetId)
      }

      // reorderTabs expects an existing index; removing the source shifts later items left.
      if (fromStoreIndex < toStoreIndex) toStoreIndex -= 1
      if (toStoreIndex >= 0 && toStoreIndex < allTabs.length && fromStoreIndex !== toStoreIndex) {
        useTabStore.getState().reorderTabs(fromStoreIndex, toStoreIndex)
      }
      useTabStore.getState().moveTabToGroup(tabId, null)
    },
    [tabs]
  )

  const getTabDropIntent = useCallback(
    (e: DragEvent, tabId: string, tabIndex: number): TabDropIntent | null => {
      if (dragTabId === null || dragTabId === tabId) return null
      const rect = e.currentTarget.getBoundingClientRect()
      const offset = e.clientX - rect.left
      const edgeWidth = rect.width * GROUP_DROP_CENTER_RATIO
      if (offset < edgeWidth) return { type: 'insert', position: tabIndex }
      if (offset > rect.width - edgeWidth) return { type: 'insert', position: tabIndex + 1 }
      return { type: 'group-tab', tabId }
    },
    [dragTabId]
  )

  const handleContainerDragOver = useCallback(
    (e: DragEvent) => {
      if (dragTabId === null) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      const next = computeDropPosition(e.clientX)
      setDropIntent((prev) =>
        prev?.type === 'insert' && prev.position === next
          ? prev
          : { type: 'insert', position: next }
      )
    },
    [dragTabId, computeDropPosition]
  )

  const handleContainerDrop = useCallback(
    (e: DragEvent) => {
      if (dragTabId === null) return
      e.preventDefault()
      const position =
        dropIntent?.type === 'insert' ? dropIntent.position : computeDropPosition(e.clientX)
      moveTabToVisiblePosition(dragTabId, position)
      setDragTabId(null)
      setDropIntent(null)
    },
    [dragTabId, dropIntent, computeDropPosition, moveTabToVisiblePosition]
  )

  const handleGroupDragOver = useCallback(
    (e: DragEvent, groupId: string) => {
      if (dragTabId === null) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'move'
      setDropIntent((prev) =>
        prev?.type === 'group-existing' && prev.groupId === groupId
          ? prev
          : { type: 'group-existing', groupId }
      )
    },
    [dragTabId]
  )

  const handleGroupDrop = useCallback(
    (e: DragEvent, group: TabGroup) => {
      if (dragTabId === null) return
      e.preventDefault()
      e.stopPropagation()

      if (!group.tabIds.includes(dragTabId)) {
        useTabStore.getState().moveTabToGroup(dragTabId, group.id)
      }

      setDragTabId(null)
      setDropIntent(null)
    },
    [dragTabId]
  )

  const handleStandaloneTabDragOver = useCallback(
    (e: DragEvent, tabId: string, tabIndex: number) => {
      const nextIntent = getTabDropIntent(e, tabId, tabIndex)
      if (!nextIntent) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'move'
      setDropIntent((prev) =>
        JSON.stringify(prev) === JSON.stringify(nextIntent) ? prev : nextIntent
      )
    },
    [getTabDropIntent]
  )

  const handleStandaloneTabDrop = useCallback(
    (e: DragEvent, targetTabId: string, tabIndex: number) => {
      const nextIntent = getTabDropIntent(e, targetTabId, tabIndex)
      if (dragTabId === null || !nextIntent) return
      e.preventDefault()
      e.stopPropagation()
      if (nextIntent.type === 'group-tab') {
        useTabStore.getState().createTabGroup([targetTabId, dragTabId])
      } else if (nextIntent.type === 'insert') {
        moveTabToVisiblePosition(dragTabId, nextIntent.position)
      }
      setDragTabId(null)
      setDropIntent(null)
    },
    [dragTabId, getTabDropIntent, moveTabToVisiblePosition]
  )

  const handleCreateNote = useCallback(() => {
    createNewNote()
  }, [])

  const handleOpenFilePicker = useCallback(() => {
    setShowFilePicker(true)
  }, [])

  const handleTabContextMenu = useCallback((e: MouseEvent, tabId: string) => {
    e.preventDefault()
    setTabMenu({ x: e.clientX, y: e.clientY, tabId })
  }, [])

  const handleGroupContextMenu = useCallback((e: MouseEvent, groupId: string) => {
    e.preventDefault()
    setGroupEditMenu({ x: e.clientX, y: e.clientY, groupId })
  }, [])

  const handleToggleSplitMenu = useCallback(() => {
    const rect = splitButtonRef.current?.getBoundingClientRect()
    if (!rect) return
    setSplitMenuPosition((current) => (current ? null : { x: rect.left, y: rect.bottom }))
  }, [])

  const renderTab = useCallback(
    (tab: TabItem) => (
      <Tab
        key={tab.id}
        tab={tab}
        isActive={tab.id === activeTabId}
        showParentName={duplicateNames.has(tab.name)}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onContextMenu={handleTabContextMenu}
      />
    ),
    [activeTabId, duplicateNames, handleDragEnd, handleDragStart, handleTabContextMenu]
  )

  return (
    <div
      className="h-[38px] flex items-end shrink-0 bg-fog-grey/50 relative w-full"
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
    >
      {/* Bottom border line - absolutely positioned so active tab (z-10) paints over it */}
      <div className="absolute bottom-0 left-0 right-0 h-px bg-border-gray z-[1]" />

      {/* Left collapsed area: space for Mac traffic lights + open toggle */}
      {isLeftCollapsed && (
        <div className="flex items-center pl-[82px] pr-[14px] h-full relative">
          <button
            onClick={toggleLeft}
            className="relative flex items-center justify-center w-8 h-8 rounded-full bg-input-bg hover:bg-surface-overlay-strong backdrop-blur-sm border border-input-border shadow-sm hover:shadow-md transition-all duration-300 ease-out text-muted-text hover:text-neutral-ink"
            style={noDragStyle}
            aria-label="Open left sidebar"
          >
            <PanelIcon side="left" isExpanded={false} size={16} />
          </button>
          <div className="absolute right-0 top-[7px] bottom-[5px] w-px bg-border-gray" />
        </div>
      )}

      {/* Scrollable tab area - container owns drag-over/drop so empty edges accept drops */}
      <div
        ref={scrollRef}
        className="flex items-end flex-1 h-full overflow-x-auto tab-scroll-hide px-[14px] gap-0 min-w-0"
        onDragOver={handleContainerDragOver}
        onDrop={handleContainerDrop}
      >
        {/* Drop indicator before first tab */}
        {dragTabId !== null && dropPosition === 0 && dragIndex !== 0 && (
          <div className="w-[2px] h-[24px] bg-maek-red rounded-full self-center shrink-0" />
        )}
        {tabs.map((tab, index) => {
          const group = groupByTabId.get(tab.id)
          if (group && group.tabIds[0] !== tab.id) return null

          const showDivider = shouldShowDivider(tabs, index, activeTabId)
          const isDragging = dragTabId !== null
          const showDropIndicator =
            isDragging &&
            dropPosition === index &&
            dropPosition !== dragIndex &&
            dropPosition !== dragIndex + 1

          const leadingDivider = index > 0 && (
            <div
              className={cn(
                'self-center mx-0 transition-all duration-150',
                showDropIndicator
                  ? 'w-[2px] h-[24px] bg-maek-red rounded-full'
                  : 'w-px h-[16px] bg-border-gray',
                !showDropIndicator && !showDivider && 'opacity-0'
              )}
            />
          )

          if (group) {
            const groupTabs = tabs.filter((candidate) => group.tabIds.includes(candidate.id))
            const groupHasActive = groupTabs.some((candidate) => candidate.id === activeTabId)
            const isGroupDropTarget = dropTargetGroupId === group.id

            if (group.collapsed) {
              return (
                <div key={group.id} className="flex items-end shrink-0">
                  {leadingDivider}
                  <button
                    type="button"
                    className={cn(
                      'mb-[3px] flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors',
                      groupHasActive
                        ? 'border-border-gray bg-surface text-neutral-ink'
                        : 'border-transparent text-muted-text hover:bg-surface-overlay hover:text-neutral-ink',
                      isGroupDropTarget && 'bg-surface-overlay-strong text-neutral-ink'
                    )}
                    style={{
                      ...noDragStyle,
                      borderColor: groupHasActive ? group.color : undefined
                    }}
                    onClick={() => useTabStore.getState().toggleTabGroupCollapsed(group.id)}
                    onContextMenu={(e) => handleGroupContextMenu(e, group.id)}
                    onDragOver={(e) => handleGroupDragOver(e, group.id)}
                    onDrop={(e) => handleGroupDrop(e, group)}
                    title={group.title}
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: group.color }}
                    />
                    <span className="max-w-[96px] truncate">{group.title}</span>
                    <span className="text-[10px] text-muted-text">{groupTabs.length}</span>
                  </button>
                </div>
              )
            }

            return (
              <div key={group.id} className="flex items-end shrink-0">
                {leadingDivider}
                <div
                  className={cn(
                    'mb-0 flex items-end rounded-t-md border-t border-x bg-surface-overlay/60 pl-1 transition-colors',
                    isGroupDropTarget && 'bg-surface-overlay-strong'
                  )}
                  style={{ ...noDragStyle, borderColor: group.color }}
                >
                  <button
                    type="button"
                    className="mb-[5px] flex h-6 items-center gap-1 rounded px-1.5 text-[11px] text-muted-text hover:bg-surface-overlay hover:text-neutral-ink"
                    onClick={() => useTabStore.getState().toggleTabGroupCollapsed(group.id)}
                    onContextMenu={(e) => handleGroupContextMenu(e, group.id)}
                    onDragOver={(e) => handleGroupDragOver(e, group.id)}
                    onDrop={(e) => handleGroupDrop(e, group)}
                    title={`Collapse ${group.title}`}
                  >
                    <ChevronDown className="h-3 w-3" />
                    <FolderKanban className="h-3 w-3" style={{ color: group.color }} />
                    <span className="max-w-[82px] truncate">{group.title}</span>
                  </button>
                  {groupTabs.map((groupTab) => renderTab(groupTab))}
                </div>
              </div>
            )
          }

          return (
            <div
              key={tab.id}
              className={cn(
                'flex items-end shrink-0 rounded-t-md transition-colors',
                dropTargetTabId === tab.id && 'bg-surface-overlay-strong'
              )}
              onDragOver={(e) => handleStandaloneTabDragOver(e, tab.id, index)}
              onDrop={(e) => handleStandaloneTabDrop(e, tab.id, index)}
            >
              {/* Vertical divider / drop indicator */}
              {leadingDivider}
              {renderTab(tab)}
            </div>
          )
        })}
        {/* Drop indicator after last tab */}
        {dragTabId !== null && dropPosition === tabs.length && dropPosition !== dragIndex + 1 && (
          <div className="w-[2px] h-[24px] bg-maek-red rounded-full self-center shrink-0" />
        )}
      </div>

      {/* Right fixed tab actions */}
      {tabs.length > 0 && (
        <div className="relative shrink-0 flex items-center self-end mb-[3px]" style={noDragStyle}>
          <button
            ref={plusButtonRef}
            onClick={() => setShowMenu((v) => !v)}
            className="w-7 h-7 flex items-center justify-center rounded text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
            aria-label="New note"
          >
            <Plus className="w-4 h-4" />
          </button>
          {showMenu && (
            <NewNoteMenu
              onClose={() => setShowMenu(false)}
              onCreateNote={handleCreateNote}
              onOpenFilePicker={handleOpenFilePicker}
              anchorRef={plusButtonRef}
            />
          )}
        </div>
      )}
      <SplitLayoutButton
        ref={splitButtonRef}
        isOpen={splitMenuPosition !== null}
        onClick={handleToggleSplitMenu}
      />
      <SaveStatus />

      {/* Right collapsed area: open toggle */}
      {isRightCollapsed && (
        <div className="flex items-center pl-[14px] pr-[14px] h-full relative">
          <div className="absolute left-0 top-[7px] bottom-[5px] w-px bg-border-gray" />
          <button
            onClick={toggleRight}
            className="relative flex items-center justify-center w-8 h-8 rounded-full bg-input-bg hover:bg-surface-overlay-strong backdrop-blur-sm border border-input-border shadow-sm hover:shadow-md transition-all duration-300 ease-out text-muted-text hover:text-neutral-ink"
            style={noDragStyle}
            aria-label="Open right sidebar"
          >
            <PanelIcon side="right" isExpanded={false} size={16} />
          </button>
        </div>
      )}

      {/* File picker modal */}
      {showFilePicker && <FilePicker onClose={() => setShowFilePicker(false)} />}
      {tabMenu && (
        <TabGroupMenu
          x={tabMenu.x}
          y={tabMenu.y}
          tabId={tabMenu.tabId}
          groups={tabGroups}
          currentGroup={groupByTabId.get(tabMenu.tabId) ?? null}
          onClose={() => setTabMenu(null)}
        />
      )}
      {groupEditMenu && (
        <TabGroupEditMenu
          key={groupEditMenu.groupId}
          x={groupEditMenu.x}
          y={groupEditMenu.y}
          group={tabGroups.find((group) => group.id === groupEditMenu.groupId) ?? null}
          onClose={() => setGroupEditMenu(null)}
        />
      )}
      <SplitLayoutMenu
        isOpen={splitMenuPosition !== null}
        position={splitMenuPosition}
        layout={splitLayout}
        onClose={() => setSplitMenuPosition(null)}
      />
    </div>
  )
}

interface TabGroupMenuProps {
  x: number
  y: number
  tabId: string
  groups: TabGroup[]
  currentGroup: TabGroup | null
  onClose: () => void
}

interface TabGroupEditMenuProps {
  x: number
  y: number
  group: TabGroup | null
  onClose: () => void
}

interface SplitLayoutButtonProps {
  isOpen: boolean
  onClick: () => void
}

const SPLIT_LAYOUT_OPTIONS: Array<{
  layout: EditorSplitLayout
  label: string
  icon: typeof Square
}> = [
  { layout: 'single', label: 'Single Pane', icon: Square },
  { layout: 'columns-2', label: 'Two Columns', icon: Columns2 },
  { layout: 'columns-3', label: 'Three Columns', icon: Columns3 },
  { layout: 'rows-2', label: 'Two Rows', icon: Rows2 },
  { layout: 'rows-3', label: 'Three Rows', icon: Rows3 },
  { layout: 'grid-2x2', label: 'Two by Two Grid', icon: Grid2X2 }
]

const opaqueMenuClass = 'opaque-menu-surface'

const SplitLayoutButton = forwardRef<HTMLButtonElement, SplitLayoutButtonProps>(
  ({ isOpen, onClick }, ref): ReactElement => {
    return (
      <button
        ref={ref}
        type="button"
        className={cn(
          'mb-[3px] flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted-text transition-colors hover:bg-surface-overlay hover:text-neutral-ink',
          isOpen && 'bg-surface-overlay-strong text-neutral-ink'
        )}
        style={noDragStyle}
        title="Editor split layout"
        aria-label="Editor split layout"
        onClick={onClick}
      >
        <Columns2 className="h-4 w-4" />
      </button>
    )
  }
)
SplitLayoutButton.displayName = 'SplitLayoutButton'

interface SplitLayoutMenuProps {
  isOpen: boolean
  position: { x: number; y: number } | null
  layout: EditorSplitLayout
  onClose: () => void
}

function SplitLayoutMenu({
  isOpen,
  position,
  layout,
  onClose
}: SplitLayoutMenuProps): ReactElement | null {
  return (
    <FloatingMenu
      isOpen={isOpen}
      position={position}
      onClose={onClose}
      minWidth={190}
      className={opaqueMenuClass}
    >
      {SPLIT_LAYOUT_OPTIONS.map((option) => {
        const Icon = option.icon
        return (
          <MenuItem
            key={option.layout}
            icon={<Icon className="h-4 w-4" />}
            label={option.label}
            selected={option.layout === layout}
            onClick={() => {
              useTabStore.getState().setSplitLayout(option.layout)
              onClose()
            }}
          />
        )
      })}
    </FloatingMenu>
  )
}

function TabGroupMenu({
  x,
  y,
  tabId,
  groups,
  currentGroup,
  onClose
}: TabGroupMenuProps): ReactElement {
  const allTabs = useTabs()
  const visibleTabs = useMemo(() => allTabs.filter((tab) => !tab.isPopup), [allTabs])
  const fallbackGroupTabId = useMemo(() => {
    const index = visibleTabs.findIndex((tab) => tab.id === tabId)
    if (index === -1) return null
    return visibleTabs[index + 1]?.id ?? visibleTabs[index - 1]?.id ?? null
  }, [tabId, visibleTabs])

  const handleCreateGroup = (): void => {
    if (!fallbackGroupTabId) return
    useTabStore.getState().createTabGroup([tabId, fallbackGroupTabId])
    onClose()
  }

  const handleMoveToGroup = (groupId: string): void => {
    useTabStore.getState().moveTabToGroup(tabId, groupId)
    onClose()
  }

  const handleRemoveFromGroup = (): void => {
    useTabStore.getState().moveTabToGroup(tabId, null)
    onClose()
  }

  const targetGroups = groups.filter((group) => group.id !== currentGroup?.id)

  return (
    <FloatingMenu
      isOpen
      position={{ x, y }}
      onClose={onClose}
      minWidth={200}
      className={opaqueMenuClass}
    >
      {!currentGroup && (
        <MenuItem
          icon={<FolderKanban className="h-4 w-4" />}
          label="Create Group"
          disabled={!fallbackGroupTabId}
          onClick={handleCreateGroup}
        />
      )}
      {!currentGroup && targetGroups.length > 0 && <MenuSeparator />}
      {currentGroup && (
        <MenuItem
          icon={<Ungroup className="h-4 w-4" />}
          label="Remove from Group"
          onClick={handleRemoveFromGroup}
        />
      )}
      {currentGroup && targetGroups.length > 0 && <MenuSeparator />}
      {targetGroups.length > 0 ? (
        targetGroups.map((group) => (
          <MenuItem
            key={group.id}
            icon={<MoveRight className="h-4 w-4" />}
            label={`Move to ${group.title}`}
            labelStyle={{ color: group.color }}
            onClick={() => handleMoveToGroup(group.id)}
          />
        ))
      ) : (
        <MenuItem label="No Groups Available" disabled />
      )}
    </FloatingMenu>
  )
}

function TabGroupEditMenu({ x, y, group, onClose }: TabGroupEditMenuProps): ReactElement | null {
  const [title, setTitle] = useState(group?.title ?? '')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const id = window.setTimeout(() => inputRef.current?.focus(), 0)
    return () => window.clearTimeout(id)
  }, [])

  if (!group) return null

  const commitTitle = (): void => {
    const nextTitle = title.trim()
    if (nextTitle && nextTitle !== group.title) {
      useTabStore.getState().updateTabGroup(group.id, { title: nextTitle })
    }
  }

  return (
    <FloatingMenu
      isOpen
      position={{ x, y }}
      onClose={onClose}
      minWidth={240}
      className={opaqueMenuClass}
    >
      <div className="px-2 py-1.5">
        <div className="mb-2 flex items-center gap-2 text-xs font-medium text-neutral-ink">
          <Pencil className="h-3.5 w-3.5 text-muted-text" />
          Edit Group
        </div>
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase text-muted-text">
            Name
          </span>
          <input
            ref={inputRef}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitTitle()
                onClose()
              }
              if (e.key === 'Escape') onClose()
            }}
            className="h-8 w-full rounded-md border border-input-border bg-input-bg px-2 text-sm text-neutral-ink outline-none transition-colors focus:border-maek-red"
          />
        </label>
        <div className="mt-3">
          <div className="mb-1.5 text-[10px] font-semibold uppercase text-muted-text">Color</div>
          <div className="grid grid-cols-6 gap-1.5">
            {TAB_GROUP_COLOR_OPTIONS.map((option) => {
              const selected = option.value === group.color
              return (
                <button
                  key={option.value}
                  type="button"
                  className={cn(
                    'flex h-7 w-7 items-center justify-center rounded-md border transition-colors hover:bg-surface-overlay',
                    selected ? 'border-neutral-ink' : 'border-transparent'
                  )}
                  aria-label={option.label}
                  title={option.label}
                  onClick={() =>
                    useTabStore.getState().updateTabGroup(group.id, { color: option.value })
                  }
                >
                  <span
                    className="flex h-4 w-4 items-center justify-center rounded-full"
                    style={{ backgroundColor: option.value }}
                  >
                    {selected && <Check className="h-3 w-3 text-white" />}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </FloatingMenu>
  )
}

function SaveStatus(): ReactElement {
  const status = useAutoSaveStore((s) => s.status)

  const label = status === 'saving' ? 'Saving...' : status === 'saved' ? 'Saved' : '\u2318S to save'

  return (
    <span className="text-[11px] text-muted-text whitespace-nowrap px-3 pb-1 self-end shrink-0 transition-colors">
      {label}
    </span>
  )
}

/**
 * Determine whether to show a vertical divider before the tab at `index`.
 * Dividers are hidden adjacent to the active tab.
 */
function shouldShowDivider(
  tabs: { id: string }[],
  index: number,
  activeTabId: string | null
): boolean {
  if (index === 0) return false

  const prevTab = tabs[index - 1]
  const currentTab = tabs[index]

  // Hide divider if either adjacent tab is active
  if (prevTab.id === activeTabId || currentTab.id === activeTabId) {
    return false
  }

  return true
}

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
import { useDatabaseOperations } from '@renderer/features/explorer/hooks/useDatabaseOperations'
import { useMeetingNoteOperations } from '@renderer/features/meeting-notes'
import { useWorkspaceStore } from '@renderer/features/explorer/stores/workspaceStore'
import { resolveCreateTargetDir } from '@renderer/features/explorer/utils/createTargetDir'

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

type DragItem = { type: 'tab'; tabId: string } | { type: 'group'; groupId: string }

type TabDropIntent =
  | { type: 'bar-insert'; position: number }
  | { type: 'group-insert'; groupId: string; index: number }
  | { type: 'group-tab'; tabId: string }

type TabBarItem =
  | { type: 'tab'; id: string; tab: TabItem; tabIds: string[]; hasActive: boolean }
  | {
      type: 'group'
      id: string
      group: TabGroup
      tabs: TabItem[]
      tabIds: string[]
      hasActive: boolean
    }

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
  const { createDatabase } = useDatabaseOperations()
  const { createMeetingNote } = useMeetingNoteOperations()

  // Drag & Drop state
  const [dragItem, setDragItem] = useState<DragItem | null>(null)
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

  const tabById = useMemo(() => new Map(tabs.map((tab) => [tab.id, tab])), [tabs])

  const tabBarItems = useMemo<TabBarItem[]>(() => {
    const renderedGroupIds = new Set<string>()
    const items: TabBarItem[] = []

    for (const tab of tabs) {
      const group = groupByTabId.get(tab.id)
      if (!group) {
        items.push({
          type: 'tab',
          id: tab.id,
          tab,
          tabIds: [tab.id],
          hasActive: tab.id === activeTabId
        })
        continue
      }

      if (renderedGroupIds.has(group.id)) continue
      renderedGroupIds.add(group.id)

      const groupTabs = group.tabIds
        .map((tabId) => tabById.get(tabId))
        .filter((candidate): candidate is TabItem => Boolean(candidate))

      if (groupTabs.length === 0) continue

      items.push({
        type: 'group',
        id: group.id,
        group,
        tabs: groupTabs,
        tabIds: groupTabs.map((groupTab) => groupTab.id),
        hasActive: groupTabs.some((groupTab) => groupTab.id === activeTabId)
      })
    }

    return items
  }, [activeTabId, groupByTabId, tabById, tabs])

  const dragTopLevelIndex = useMemo(() => {
    if (dragItem === null) return -1
    return tabBarItems.findIndex((item) =>
      dragItem.type === 'group'
        ? item.type === 'group' && item.id === dragItem.groupId
        : item.tabIds.includes(dragItem.tabId)
    )
  }, [dragItem, tabBarItems])

  const dropPosition = dropIntent?.type === 'bar-insert' ? dropIntent.position : null
  const groupInsertIntent = dropIntent?.type === 'group-insert' ? dropIntent : null
  const dropTargetTabId = dropIntent?.type === 'group-tab' ? dropIntent.tabId : null

  const setDropIntentIfChanged = useCallback((nextIntent: TabDropIntent | null) => {
    setDropIntent((prev) =>
      JSON.stringify(prev) === JSON.stringify(nextIntent) ? prev : nextIntent
    )
  }, [])

  const handleDragStart = useCallback((e: DragEvent, tabId: string) => {
    setDragItem({ type: 'tab', tabId })
    setDropIntent(null)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', tabId)
  }, [])

  const handleGroupDragStart = useCallback((e: DragEvent, groupId: string) => {
    setDragItem({ type: 'group', groupId })
    setDropIntent(null)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', groupId)
  }, [])

  const handleDragEnd = useCallback(() => {
    setDragItem(null)
    setDropIntent(null)
  }, [])

  const computeBarDropPosition = useCallback((clientX: number): number => {
    const container = scrollRef.current
    if (!container) return 0
    const itemEls = container.querySelectorAll<HTMLElement>('[data-tab-bar-item]')
    if (itemEls.length === 0) return 0
    for (let i = 0; i < itemEls.length; i++) {
      const rect = itemEls[i].getBoundingClientRect()
      if (clientX < rect.left + rect.width / 2) return i
    }
    return itemEls.length
  }, [])

  const applyDropIntent = useCallback(
    (intent: TabDropIntent): void => {
      if (dragItem === null) return

      const store = useTabStore.getState()
      if (dragItem.type === 'group') {
        if (intent.type === 'bar-insert') {
          store.moveGroupToBarPosition(dragItem.groupId, intent.position)
        }
        return
      }

      if (intent.type === 'bar-insert') {
        store.moveTabToBarPosition(dragItem.tabId, intent.position)
        return
      }

      if (intent.type === 'group-insert') {
        store.moveTabToGroupAtIndex(dragItem.tabId, intent.groupId, intent.index)
        return
      }

      const groupId = store.createTabGroup([intent.tabId, dragItem.tabId])
      if (groupId) {
        store.moveTabToGroupAtIndex(dragItem.tabId, groupId, 1)
      }
    },
    [dragItem]
  )

  const getTabDropIntent = useCallback(
    (e: DragEvent, tabId: string, itemIndex: number): TabDropIntent | null => {
      if (dragItem?.type !== 'tab' || dragItem.tabId === tabId) return null
      const rect = e.currentTarget.getBoundingClientRect()
      const offset = e.clientX - rect.left
      const edgeWidth = rect.width * GROUP_DROP_CENTER_RATIO
      if (offset < edgeWidth) return { type: 'bar-insert', position: itemIndex }
      if (offset > rect.width - edgeWidth) return { type: 'bar-insert', position: itemIndex + 1 }
      return { type: 'group-tab', tabId }
    },
    [dragItem]
  )

  const getGroupTabDropIntent = useCallback(
    (e: DragEvent, groupId: string, tabId: string, groupTabIndex: number): TabDropIntent | null => {
      if (dragItem?.type !== 'tab') return null
      const rect = e.currentTarget.getBoundingClientRect()
      const offset = e.clientX - rect.left
      const index = offset < rect.width / 2 ? groupTabIndex : groupTabIndex + 1
      const currentGroup = groupByTabId.get(dragItem.tabId)
      if (currentGroup?.id === groupId) {
        const currentIndex = currentGroup.tabIds.indexOf(dragItem.tabId)
        if (currentIndex === index || currentIndex + 1 === index) return null
      }
      if (dragItem.tabId === tabId) return null
      return { type: 'group-insert', groupId, index }
    },
    [dragItem, groupByTabId]
  )

  const handleContainerDragOver = useCallback(
    (e: DragEvent) => {
      if (dragItem === null) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setDropIntentIfChanged({ type: 'bar-insert', position: computeBarDropPosition(e.clientX) })
    },
    [dragItem, computeBarDropPosition, setDropIntentIfChanged]
  )

  const handleContainerDrop = useCallback(
    (e: DragEvent) => {
      if (dragItem === null) return
      e.preventDefault()
      const intent =
        dropIntent?.type === 'bar-insert'
          ? dropIntent
          : { type: 'bar-insert' as const, position: computeBarDropPosition(e.clientX) }
      applyDropIntent(intent)
      setDragItem(null)
      setDropIntent(null)
    },
    [dragItem, dropIntent, computeBarDropPosition, applyDropIntent]
  )

  const handleGroupDragOver = useCallback(
    (e: DragEvent, group: TabGroup) => {
      if (dragItem?.type !== 'tab') return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'move'
      setDropIntentIfChanged({
        type: 'group-insert',
        groupId: group.id,
        index: group.tabIds.length
      })
    },
    [dragItem, setDropIntentIfChanged]
  )

  const handleGroupDrop = useCallback(
    (e: DragEvent, group: TabGroup) => {
      if (dragItem?.type !== 'tab') return
      e.preventDefault()
      e.stopPropagation()

      applyDropIntent(
        dropIntent?.type === 'group-insert'
          ? dropIntent
          : { type: 'group-insert', groupId: group.id, index: group.tabIds.length }
      )
      setDragItem(null)
      setDropIntent(null)
    },
    [dragItem, dropIntent, applyDropIntent]
  )

  const handleStandaloneTabDragOver = useCallback(
    (e: DragEvent, tabId: string, itemIndex: number) => {
      const nextIntent = getTabDropIntent(e, tabId, itemIndex)
      if (!nextIntent) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'move'
      setDropIntentIfChanged(nextIntent)
    },
    [getTabDropIntent, setDropIntentIfChanged]
  )

  const handleStandaloneTabDrop = useCallback(
    (e: DragEvent, targetTabId: string, itemIndex: number) => {
      const nextIntent = getTabDropIntent(e, targetTabId, itemIndex)
      if (dragItem?.type !== 'tab' || !nextIntent) return
      e.preventDefault()
      e.stopPropagation()
      applyDropIntent(nextIntent)
      setDragItem(null)
      setDropIntent(null)
    },
    [dragItem, getTabDropIntent, applyDropIntent]
  )

  const handleGroupTabDragOver = useCallback(
    (e: DragEvent, groupId: string, tabId: string, groupTabIndex: number) => {
      const nextIntent = getGroupTabDropIntent(e, groupId, tabId, groupTabIndex)
      if (!nextIntent) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'move'
      setDropIntentIfChanged(nextIntent)
    },
    [getGroupTabDropIntent, setDropIntentIfChanged]
  )

  const handleGroupTabDrop = useCallback(
    (e: DragEvent, groupId: string, tabId: string, groupTabIndex: number) => {
      const nextIntent = getGroupTabDropIntent(e, groupId, tabId, groupTabIndex)
      if (dragItem?.type !== 'tab' || !nextIntent) return
      e.preventDefault()
      e.stopPropagation()
      applyDropIntent(nextIntent)
      setDragItem(null)
      setDropIntent(null)
    },
    [dragItem, getGroupTabDropIntent, applyDropIntent]
  )

  const handleCreateNote = useCallback(() => {
    createNewNote()
  }, [])

  const getCreateTargetDir = useCallback((): string | null => {
    const { rootPath, files, createContextDir } = useWorkspaceStore.getState()
    return resolveCreateTargetDir({ rootPath, files, createContextDir })
  }, [])

  const handleCreateDatabase = useCallback(() => {
    void createDatabase(getCreateTargetDir(), 'table')
  }, [createDatabase, getCreateTargetDir])

  const handleCreateMeetingNote = useCallback(() => {
    void createMeetingNote(getCreateTargetDir())
  }, [createMeetingNote, getCreateTargetDir])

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
        {dragItem !== null && dropPosition === 0 && dragTopLevelIndex !== 0 && (
          <div className="w-[2px] h-[24px] bg-maek-red rounded-full self-center shrink-0" />
        )}
        {tabBarItems.map((item, index) => {
          const showDivider = shouldShowItemDivider(tabBarItems, index, activeTabId)
          const isDragging = dragItem !== null
          const showDropIndicator =
            isDragging &&
            dropPosition === index &&
            dropPosition !== dragTopLevelIndex &&
            dropPosition !== dragTopLevelIndex + 1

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

          if (item.type === 'group') {
            const { group, tabs: groupTabs } = item
            const isGroupDropTarget = groupInsertIntent?.groupId === group.id

            if (group.collapsed) {
              return (
                <div
                  key={group.id}
                  data-tab-bar-item={group.id}
                  className="flex items-end shrink-0"
                >
                  {leadingDivider}
                  <button
                    type="button"
                    className={cn(
                      'mb-[3px] flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors',
                      item.hasActive
                        ? 'border-border-gray bg-surface text-neutral-ink'
                        : 'border-transparent text-muted-text hover:bg-surface-overlay hover:text-neutral-ink',
                      isGroupDropTarget && 'bg-surface-overlay-strong text-neutral-ink'
                    )}
                    style={{
                      ...noDragStyle,
                      borderColor: item.hasActive ? group.color : undefined
                    }}
                    onClick={() => useTabStore.getState().toggleTabGroupCollapsed(group.id)}
                    onContextMenu={(e) => handleGroupContextMenu(e, group.id)}
                    draggable
                    onDragStart={(e) => handleGroupDragStart(e, group.id)}
                    onDragEnd={handleDragEnd}
                    onDragOver={(e) => handleGroupDragOver(e, group)}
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
              <div key={group.id} data-tab-bar-item={group.id} className="flex items-end shrink-0">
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
                    draggable
                    onDragStart={(e) => handleGroupDragStart(e, group.id)}
                    onDragEnd={handleDragEnd}
                    onDragOver={(e) => handleGroupDragOver(e, group)}
                    onDrop={(e) => handleGroupDrop(e, group)}
                    title={`Collapse ${group.title}`}
                  >
                    <ChevronDown className="h-3 w-3" />
                    <span className="max-w-[82px] truncate">{group.title}</span>
                  </button>
                  {groupTabs.map((groupTab, groupTabIndex) => (
                    <div
                      key={groupTab.id}
                      className="flex items-end"
                      onDragOver={(e) =>
                        handleGroupTabDragOver(e, group.id, groupTab.id, groupTabIndex)
                      }
                      onDrop={(e) => handleGroupTabDrop(e, group.id, groupTab.id, groupTabIndex)}
                    >
                      {groupInsertIntent?.groupId === group.id &&
                        groupInsertIntent.index === groupTabIndex && (
                          <div className="w-[2px] h-[24px] bg-maek-red rounded-full self-center shrink-0" />
                        )}
                      {renderTab(groupTab)}
                    </div>
                  ))}
                  {groupInsertIntent?.groupId === group.id &&
                    groupInsertIntent.index === groupTabs.length && (
                      <div className="w-[2px] h-[24px] bg-maek-red rounded-full self-center shrink-0" />
                    )}
                </div>
              </div>
            )
          }

          return (
            <div
              key={item.tab.id}
              data-tab-bar-item={item.tab.id}
              className={cn(
                'flex items-end shrink-0 rounded-t-md transition-colors',
                dropTargetTabId === item.tab.id && 'bg-surface-overlay-strong'
              )}
              onDragOver={(e) => handleStandaloneTabDragOver(e, item.tab.id, index)}
              onDrop={(e) => handleStandaloneTabDrop(e, item.tab.id, index)}
            >
              {/* Vertical divider / drop indicator */}
              {leadingDivider}
              {renderTab(item.tab)}
            </div>
          )
        })}
        {/* Drop indicator after last tab */}
        {dragItem !== null &&
          dropPosition === tabBarItems.length &&
          dropPosition !== dragTopLevelIndex + 1 && (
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
              onCreateDatabase={handleCreateDatabase}
              onCreateMeetingNote={handleCreateMeetingNote}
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

function shouldShowItemDivider(
  items: Array<{ tabIds: string[] }>,
  index: number,
  activeTabId: string | null
): boolean {
  if (index === 0) return false

  const prevItem = items[index - 1]
  const currentItem = items[index]

  if (
    activeTabId &&
    (prevItem.tabIds.includes(activeTabId) || currentItem.tabIds.includes(activeTabId))
  ) {
    return false
  }

  return true
}

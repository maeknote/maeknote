import { useCallback, useMemo, useRef, useState, type DragEvent } from 'react'
import { Plus } from 'lucide-react'
import { PanelIcon } from '@renderer/shared/components'
import { cn } from '@renderer/lib/utils'
import { useTabs, useActiveTabId, useDuplicateNames, useTabStore } from '../stores/tabStore'
import { useAutoSaveStore } from '../hooks/useAutoSave'
import { useWorkspaceStore } from '../../explorer/stores/workspaceStore'
import { resolveCreateTargetDir } from '../../explorer/utils/createTargetDir'
import { Tab } from './Tab'
import { NewNoteMenu } from './NewNoteMenu'
import { FilePicker } from './FilePicker'
import { createEmptyTabOpenPayload } from '../utils/frontmatter'

interface TabBarProps {
  isLeftCollapsed: boolean
  isRightCollapsed: boolean
  toggleLeft: () => void
  toggleRight: () => void
}

const noDragStyle = { WebkitAppRegion: 'no-drag' } as React.CSSProperties

export async function createNewNote(): Promise<void> {
  const { rootPath, files, createContextDir } = useWorkspaceStore.getState()
  const targetDir = resolveCreateTargetDir({ rootPath, files, createContextDir })
  if (!targetDir || !rootPath) return

  // Generate unique file name
  const existingNames = new Set(
    files.filter((f) => !f.isDir && f.parent === targetDir).map((f) => f.name)
  )
  let name = 'Untitled.md'
  let counter = 1
  while (existingNames.has(name)) {
    name = `Untitled ${counter}.md`
    counter++
  }

  const filePath = targetDir + '/' + name
  const parentName = targetDir === rootPath ? '' : (targetDir.split('/').pop() ?? '')
  const result = await window.api.writeFile(filePath, '')
  if (result.success) {
    useTabStore.getState().openTab(filePath, name, parentName, createEmptyTabOpenPayload(), false)
  }
}

export function TabBar({
  isLeftCollapsed,
  isRightCollapsed,
  toggleLeft,
  toggleRight,
}: TabBarProps) {
  const allTabs = useTabs()
  const tabs = useMemo(() => allTabs.filter((t) => !t.isPopup), [allTabs])
  const activeTabId = useActiveTabId()
  const duplicateNames = useDuplicateNames()

  // Drag & Drop state
  const [dragTabId, setDragTabId] = useState<string | null>(null)
  const [dropPosition, setDropPosition] = useState<number | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  // New note menu & file picker state
  const [showMenu, setShowMenu] = useState(false)
  const [showFilePicker, setShowFilePicker] = useState(false)
  const plusButtonRef = useRef<HTMLButtonElement>(null)

  const dragIndex = useMemo(
    () => (dragTabId === null ? -1 : tabs.findIndex((t) => t.id === dragTabId)),
    [dragTabId, tabs]
  )

  const handleDragStart = useCallback((e: DragEvent, tabId: string) => {
    setDragTabId(tabId)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', tabId)
  }, [])

  const handleDragEnd = useCallback(() => {
    setDragTabId(null)
    setDropPosition(null)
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

  const handleContainerDragOver = useCallback(
    (e: DragEvent) => {
      if (dragTabId === null) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      const next = computeDropPosition(e.clientX)
      setDropPosition((prev) => (prev === next ? prev : next))
    },
    [dragTabId, computeDropPosition]
  )

  const handleContainerDrop = useCallback(
    (e: DragEvent) => {
      if (dragTabId === null) return
      e.preventDefault()
      const position = dropPosition ?? computeDropPosition(e.clientX)
      const allTabs = useTabStore.getState().tabs
      const fromStoreIndex = allTabs.findIndex((t) => t.id === dragTabId)
      if (fromStoreIndex >= 0) {
        // Map visible-tab drop position back to a store index.
        let toStoreIndex: number
        if (position >= tabs.length) {
          const lastVisibleId = tabs[tabs.length - 1]?.id
          const lastStoreIdx = lastVisibleId
            ? allTabs.findIndex((t) => t.id === lastVisibleId)
            : -1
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
      }
      setDragTabId(null)
      setDropPosition(null)
    },
    [dragTabId, dropPosition, tabs, computeDropPosition]
  )

  const handleCreateNote = useCallback(() => {
    createNewNote()
  }, [])

  const handleOpenFilePicker = useCallback(() => {
    setShowFilePicker(true)
  }, [])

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
          const isActive = tab.id === activeTabId
          const showDivider = shouldShowDivider(tabs, index, activeTabId)
          const isDragging = dragTabId !== null
          const showDropIndicator =
            isDragging &&
            dropPosition === index &&
            dropPosition !== dragIndex &&
            dropPosition !== dragIndex + 1

          return (
            <div key={tab.id} data-tab-id={tab.id} className="flex items-end shrink-0">
              {/* Vertical divider / drop indicator */}
              {index > 0 && (
                <div
                  className={cn(
                    'self-center mx-0 transition-all duration-150',
                    showDropIndicator
                      ? 'w-[2px] h-[24px] bg-maek-red rounded-full'
                      : 'w-px h-[16px] bg-border-gray',
                    !showDropIndicator && !showDivider && 'opacity-0'
                  )}
                />
              )}
              <Tab
                tab={tab}
                isActive={isActive}
                showParentName={duplicateNames.has(tab.name)}
                onDragStart={handleDragStart}
                onDragEnd={handleDragEnd}
              />
            </div>
          )
        })}
        {/* Drop indicator after last tab */}
        {dragTabId !== null &&
          dropPosition === tabs.length &&
          dropPosition !== dragIndex + 1 && (
            <div className="w-[2px] h-[24px] bg-maek-red rounded-full self-center shrink-0" />
          )}

        {/* New note button - only shown when tabs exist */}
        {tabs.length > 0 && (
          <div className="relative shrink-0 flex items-center self-end mb-[3px] ml-1" style={noDragStyle}>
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
      </div>

      {/* Save status */}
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
    </div>
  )
}

function SaveStatus() {
  const status = useAutoSaveStore((s) => s.status)

  const label =
    status === 'saving'
      ? 'Saving...'
      : status === 'saved'
        ? 'Saved'
        : '\u2318S to save'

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

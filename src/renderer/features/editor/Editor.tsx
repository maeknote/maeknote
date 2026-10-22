import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode
} from 'react'
import { useGlobalShortcuts } from './hooks/useGlobalShortcuts'
import { FilePlus, FileText, FolderOpen } from 'lucide-react'
import { useLayout } from '@renderer/context'
import { EditorPane } from './components/EditorPane'
import { FrontmatterPanel } from './components/FrontmatterPanel'
import { SaveProblemBanner } from './components/SaveProblemBanner'
import { TitleBar } from './components/TitleBar'
import { FileHeaderSlotProvider } from './components/file-header/FileHeaderSlot'
import { BrowserPagesPanel } from './components/BrowserPagesPanel'
import { ViewGroupBar } from './components/ViewGroupBar'
import { TabBar } from './components/TabBar'
import { FilePicker } from './components/FilePicker'
import { UnsupportedFileView } from './components/UnsupportedFileView'
import { PreviewPane } from './components/preview'
import { WorkspaceSettingsView } from './components/WorkspaceSettingsView'
import { DatabaseViewContainer } from '../database'
import { MeetingNoteActions } from '../meeting-notes'
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  useToast
} from '@renderer/shared/components'
import { useDatabaseOperations } from '../explorer/hooks/useDatabaseOperations'
import { useWorkspaceStore } from '../explorer/stores/workspaceStore'
import { useTabBridge } from './hooks/useTabBridge'
import { useTabPersistence } from './hooks/useTabPersistence'
import { useAutoSave } from './hooks/useAutoSave'
import { describeUnsavedOutcome, runAfterSave, saveTabSession } from './services/tabSaveService'
import { useExternalFileSync } from './hooks/useExternalFileSync'
import {
  useActivePaneId,
  useSplitLayout,
  useSplitPanes,
  useTabStore,
  useTabs
} from './stores/tabStore'
import { isEditableMarkdownTab } from './utils/frontmatter'
import { cn } from '@renderer/lib/utils'
import type { EditorSplitLayout, EditorSplitPane, TabItem } from './types'
import { createNewNote } from './utils/createNewNote'

export function Editor(): ReactElement {
  const { isLeftCollapsed, toggleLeft } = useLayout()
  const tabs = useTabs()
  const splitLayout = useSplitLayout()
  const splitPanes = useSplitPanes()
  const activePaneId = useActivePaneId()
  const [showFilePicker, setShowFilePicker] = useState(false)

  // Global keyboard shortcuts (⌘N, ⌘P/⌘O, ⌘W, ⌘⇧T, ⌘[, ⌘], ⌘1-9)
  useGlobalShortcuts({
    onOpenFilePicker: useCallback(() => setShowFilePicker(true), [])
  })

  // Bridge: explorer file selection → tab store
  useTabBridge()
  // Persist/restore tab sessions to .maek/tabs.json
  useTabPersistence()
  // Auto-save dirty tabs on debounce, tab switch, blur, and beforeunload
  useAutoSave()
  // Detect external file modifications and sync open tabs
  useExternalFileSync()

  const visibleTabs = useMemo(() => tabs.filter((tab) => !tab.isPopup), [tabs])

  const handleUpdate = useCallback((tabId: string, content: string) => {
    useTabStore.getState().updateBodyContent(tabId, content)
  }, [])

  const handleSave = useCallback(async (tabId: string, content: string) => {
    const currentTab = useTabStore.getState().tabs.find((tab) => tab.id === tabId)
    if (!currentTab || !isEditableMarkdownTab(currentTab)) return
    if (currentTab.bodyContent !== content) {
      useTabStore.getState().updateBodyContent(tabId, content)
    }
    await saveTabSession(currentTab.sessionId, { showStatus: true })
  }, [])

  const { renameDatabase } = useDatabaseOperations()
  const { showToast } = useToast()

  const handleRename = useCallback(
    async (tab: TabItem, newFileName: string) => {
      // Database tabs go through the dedicated rename flow that keeps the SQLite
      // registry, the file tree, and any open tabs in sync with the disk rename.
      if (tab.viewKind === 'database') {
        const { rootPath, databases } = useWorkspaceStore.getState()
        if (!rootPath) throw new Error('No workspace open')
        const target = databases.find((d) => {
          const rel = d.folderPath.split('/').filter(Boolean).join('/')
          const abs = rel ? `${rootPath}/${rel}` : rootPath
          return abs === tab.id
        })
        if (!target) throw new Error('Database not found in registry')
        const result = await renameDatabase(target.id, newFileName)
        if (result === null) throw new Error('Rename failed')
        return
      }

      const oldPath = tab.id
      const dir = oldPath.substring(0, oldPath.lastIndexOf('/'))
      const newPath = dir + '/' + newFileName

      if (oldPath === newPath) return

      // Save first and hold the session while the path changes, so no edit is
      // written to the old path after the move or left unsaved by it.
      // The header rolls the name back when this throws.
      let message: string | null = null
      try {
        const renamed = await runAfterSave(tab.sessionId, async () => {
          const result = await window.api.moveFile(oldPath, newPath)
          if (!result.success) throw new Error(result.error)
          useTabStore.getState().rebasePaths(oldPath, newPath)
        })
        if (!renamed.ok) message = describeUnsavedOutcome(renamed.outcome)
      } catch (err) {
        message = err instanceof Error ? err.message : 'Failed to rename'
      }
      if (message) {
        showToast(message, 'error')
        throw new Error(message)
      }
    },
    [renameDatabase, showToast]
  )

  const paneTabs = useMemo(
    () =>
      splitPanes.map((pane) => ({
        pane,
        tab: tabs.find((candidate) => candidate.id === pane.activeTabId) ?? null
      })),
    [splitPanes, tabs]
  )

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      {/* Tab Bar */}
      <TabBar isLeftCollapsed={isLeftCollapsed} toggleLeft={toggleLeft} />

      <ViewGroupBar />
      <BrowserPagesPanel />

      {/* Editor content */}
      <div
        id="editor-content-area"
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        {visibleTabs.length > 0 ? (
          <SplitPaneLayout
            layout={splitLayout}
            panes={paneTabs}
            activePaneId={activePaneId}
            onUpdate={handleUpdate}
            onSave={handleSave}
            onRename={handleRename}
            onOpenExisting={() => setShowFilePicker(true)}
          />
        ) : (
          <EmptyState onCreateNote={createNewNote} onOpenExisting={() => setShowFilePicker(true)} />
        )}
        <RetainedPreviewLayer
          panes={paneTabs}
          tabs={tabs}
          onUpdate={handleUpdate}
          onSave={handleSave}
          onRename={handleRename}
          onOpenExisting={() => setShowFilePicker(true)}
        />
      </div>

      {/* File picker modal (for EmptyState) */}
      {showFilePicker && <FilePicker onClose={() => setShowFilePicker(false)} />}
    </div>
  )
}

interface SplitPaneLayoutProps {
  layout: EditorSplitLayout
  panes: Array<{ pane: EditorSplitPane; tab: TabItem | null }>
  activePaneId: string
  onUpdate: (tabId: string, content: string) => void
  onSave: (tabId: string, content: string) => void
  onRename: (tab: TabItem, newFileName: string) => Promise<void>
  onOpenExisting: () => void
}

export function SplitPaneLayout({
  layout,
  panes,
  activePaneId,
  onUpdate,
  onSave,
  onRename,
  onOpenExisting
}: SplitPaneLayoutProps): ReactElement {
  const sizes = useTabStore((state) => state.splitSizes)
  const activeGroup = useTabStore((state) => state.activeViewGroupId)
  const groupProps = (key: string) => ({
    defaultLayout: sizes[key]
      ? Object.fromEntries(sizes[key].map((size, index) => [`${key}-${index}`, size]))
      : undefined,
    onLayoutChanged: (value: Record<string, number>) =>
      useTabStore.getState().updateSplitSizes(key, Object.values(value))
  })
  const renderPane = ({
    pane,
    tab
  }: {
    pane: EditorSplitPane
    tab: TabItem | null
  }): ReactElement => (
    <div key={pane.id} data-preview-slot={pane.id} className="h-full min-h-0 w-full min-w-0">
      {tab?.viewKind === 'preview' ? null : (
        <EditorPaneHost
          key={pane.id}
          paneId={pane.id}
          tab={tab}
          // A single pane needs no active outline; it would draw a line under the tab bar.
          isActivePane={layout !== 'single' && pane.id === activePaneId}
          onUpdate={onUpdate}
          onSave={onSave}
          onRename={onRename}
          onOpenExisting={onOpenExisting}
        />
      )}
    </div>
  )

  if (layout === 'single') {
    return (
      <div className="min-h-0 flex-1 overflow-hidden">{panes[0] ? renderPane(panes[0]) : null}</div>
    )
  }

  if (layout === 'grid-2x2') {
    return (
      <ResizablePanelGroup
        key={`${activeGroup}:${layout}`}
        {...groupProps(layout)}
        orientation="vertical"
        className="min-h-0 flex-1 overflow-hidden"
      >
        {[0, 2].map((startIndex, rowIndex) => (
          <ResizablePaneSlot
            id={`${layout}-${rowIndex}`}
            key={startIndex}
            showHandle={rowIndex > 0}
            defaultSize={50}
          >
            <ResizablePanelGroup
              key={`${activeGroup}:${layout}:row-${rowIndex}`}
              {...groupProps(`${layout}-row-${rowIndex}`)}
              orientation="horizontal"
              className="min-h-0"
            >
              {[startIndex, startIndex + 1].map((paneIndex, columnIndex) => (
                <ResizablePaneSlot
                  id={`${layout}-row-${rowIndex}-${columnIndex}`}
                  key={panes[paneIndex]?.pane.id ?? paneIndex}
                  showHandle={columnIndex > 0}
                  defaultSize={50}
                >
                  {panes[paneIndex] ? renderPane(panes[paneIndex]) : null}
                </ResizablePaneSlot>
              ))}
            </ResizablePanelGroup>
          </ResizablePaneSlot>
        ))}
      </ResizablePanelGroup>
    )
  }

  const orientation =
    layout === 'rows-2' || layout === 'rows-3' ? ('vertical' as const) : ('horizontal' as const)
  const paneCount = layout.endsWith('-3') ? 3 : 2
  const defaultSize = 100 / paneCount

  return (
    <ResizablePanelGroup
      key={`${activeGroup}:${layout}`}
      {...groupProps(layout)}
      orientation={orientation}
      className="min-h-0 flex-1 overflow-hidden"
    >
      {panes.slice(0, paneCount).map((pane, index) => (
        <ResizablePaneSlot
          id={`${layout}-${index}`}
          key={pane.pane.id}
          showHandle={index > 0}
          defaultSize={defaultSize}
        >
          {renderPane(pane)}
        </ResizablePaneSlot>
      ))}
    </ResizablePanelGroup>
  )
}

interface ResizablePaneSlotProps {
  id: string
  showHandle: boolean
  defaultSize: number
  children: ReactNode
}

function ResizablePaneSlot({
  id,
  showHandle,
  defaultSize,
  children
}: ResizablePaneSlotProps): ReactElement {
  return (
    <>
      {showHandle && <ResizableHandle className="hover:bg-surface-overlay" />}
      <ResizablePanel
        id={id}
        defaultSize={defaultSize}
        minSize="120px"
        className="h-full min-h-0 min-w-0"
      >
        {children}
      </ResizablePanel>
    </>
  )
}

interface EditorPaneHostProps {
  paneId: string
  tab: TabItem | null
  isActivePane: boolean
  onUpdate: (tabId: string, content: string) => void
  onSave: (tabId: string, content: string) => void
  onRename: (tab: TabItem, newFileName: string) => Promise<void>
  onOpenExisting: () => void
  isVisible?: boolean
  onSourceSize?: (bytes: number) => void
}

function EditorPaneHost({
  paneId,
  tab,
  isActivePane,
  onUpdate,
  onSave,
  onRename,
  onOpenExisting,
  isVisible = true,
  onSourceSize
}: EditorPaneHostProps): ReactElement {
  const handleActivatePane = useCallback(() => {
    useTabStore.getState().setActivePane(paneId)
  }, [paneId])
  const [headerActions, setHeaderActions] = useState<HTMLDivElement | null>(null)

  if (!tab) {
    return (
      <div
        className={cn(
          'flex h-full min-h-0 w-full min-w-0 overflow-hidden border border-transparent',
          isActivePane && 'border-border-gray'
        )}
        onPointerDownCapture={handleActivatePane}
        onFocusCapture={handleActivatePane}
        onMouseDown={handleActivatePane}
      >
        <EmptyState onCreateNote={createNewNote} onOpenExisting={onOpenExisting} />
      </div>
    )
  }

  return (
    <div
      className={cn(
        'flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden border border-transparent bg-surface',
        isActivePane && 'border-border-gray'
      )}
      onPointerDownCapture={handleActivatePane}
      onFocusCapture={handleActivatePane}
      onMouseDown={handleActivatePane}
    >
      <FileHeaderSlotProvider actions={headerActions}>
        <TitleBar
          tab={tab}
          onRename={(newName) => onRename(tab, newName)}
          actionsRef={setHeaderActions}
        />
        {isEditableMarkdownTab(tab) && <SaveProblemBanner tab={tab} />}
        <div className="min-h-0 flex-1 overflow-hidden">
          {isEditableMarkdownTab(tab) ? (
            <div className="flex h-full min-h-0 flex-col overflow-hidden">
              {tab.viewKind === 'meeting' && <MeetingNoteActions tab={tab} />}
              {tab.viewKind !== 'meeting' && tab.frontmatter.hasFrontmatter && (
                <FrontmatterPanel tab={tab} onSave={() => void onSave(tab.id, tab.bodyContent)} />
              )}
              <div className="min-h-0 flex-1 overflow-hidden">
                <EditorPane
                  key={tab.id}
                  tabId={tab.id}
                  initialContent={tab.bodyContent}
                  onUpdate={(content) => onUpdate(tab.id, content)}
                  onSave={(content) => onSave(tab.id, content)}
                />
              </div>
            </div>
          ) : tab.viewKind === 'preview' ? (
            <div
              className={cn(
                'flex h-full min-h-0 flex-col overflow-hidden',
                tab.previewFormat !== 'html' && 'px-3 pb-3 pt-2'
              )}
            >
              <div
                className={cn(
                  'h-full min-h-0 overflow-hidden',
                  tab.previewFormat === 'html' ? 'bg-white' : 'glass-surface'
                )}
              >
                <PreviewPane tab={tab} isActive={isVisible} onSourceSize={onSourceSize} />
              </div>
            </div>
          ) : tab.viewKind === 'database' ? (
            <DatabaseViewContainer databaseFolderPath={tab.id} />
          ) : tab.viewKind === 'workspace-settings' ? (
            <WorkspaceSettingsView settingsPath={tab.id} settingsName={tab.name} />
          ) : (
            <UnsupportedFileView />
          )}
        </div>
      </FileHeaderSlotProvider>
    </div>
  )
}

interface EmptyStateProps {
  onCreateNote: () => void
  onOpenExisting: () => void
}

function EmptyState({ onCreateNote, onOpenExisting }: EmptyStateProps): ReactElement {
  return (
    <div className="flex flex-col items-center justify-center h-full text-muted-text select-none gap-4">
      <FileText className="w-10 h-10 opacity-20" />
      <div className="flex flex-col items-center gap-1">
        <button
          onClick={onCreateNote}
          className="flex items-center gap-2 px-4 py-2 text-sm text-neutral-ink hover:text-maek-red transition-colors"
        >
          <FilePlus className="w-4 h-4" />
          New Note
        </button>
        <button
          onClick={onOpenExisting}
          className="flex items-center gap-2 px-4 py-2 text-sm text-neutral-ink hover:text-maek-red transition-colors"
        >
          <FolderOpen className="w-4 h-4" />
          Open Existing Note
        </button>
      </div>
    </div>
  )
}

interface PreviewPlacement {
  key: string
  paneId: string
  left: number
  top: number
  width: number
  height: number
}
const MAX_RETAINED_PREVIEWS = 8
const RETAINED_SOURCE_BUDGET = 128 * 1024 * 1024

export function RetainedPreviewLayer({
  panes,
  tabs,
  ...handlers
}: Omit<SplitPaneLayoutProps, 'layout' | 'activePaneId'> & { tabs: TabItem[] }): ReactElement {
  const focusedPaneId = useActivePaneId()
  const [placements, setPlacements] = useState<PreviewPlacement[]>([])
  const [sourceSizes, setSourceSizes] = useState<Record<string, number>>({})
  const reportSize = useCallback((key: string, bytes: number): void => {
    setSourceSizes((current) => (current[key] === bytes ? current : { ...current, [key]: bytes }))
  }, [])
  const visitClock = useRef(0)
  const visited = useRef(new Map<string, { sessionId: string; paneId: string; lastUsed: number }>())
  const active = panes.filter((entry) => entry.tab?.viewKind === 'preview')
  const activeKeys = new Set(active.map(({ tab, pane }) => `${tab!.sessionId}:${pane.id}`))
  for (const [key, entry] of visited.current)
    if (!tabs.some((tab) => tab.sessionId === entry.sessionId && tab.viewKind === 'preview'))
      visited.current.delete(key)
  for (const { tab, pane } of active) {
    const key = `${tab!.sessionId}:${pane.id}`
    visited.current.set(key, {
      sessionId: tab!.sessionId,
      paneId: pane.id,
      lastUsed: ++visitClock.current
    })
  }
  let retainedBytes = [...visited.current.keys()].reduce(
    (total, key) => total + (sourceSizes[key] ?? 0),
    0
  )
  for (const [key] of [...visited.current].sort((a, b) => a[1].lastUsed - b[1].lastUsed)) {
    if (visited.current.size <= MAX_RETAINED_PREVIEWS && retainedBytes <= RETAINED_SOURCE_BUDGET)
      break
    if (!activeKeys.has(key)) {
      visited.current.delete(key)
      retainedBytes -= sourceSizes[key] ?? 0
    }
  }
  useEffect(() => {
    setSourceSizes((current) => {
      const kept = Object.fromEntries(
        Object.entries(current).filter(([key]) => visited.current.has(key))
      )
      return Object.keys(kept).length === Object.keys(current).length ? current : kept
    })
  }, [tabs])
  useLayoutEffect(() => {
    const root = document.getElementById('editor-content-area')
    if (!root) return
    const update = (): void => {
      const origin = root.getBoundingClientRect()
      setPlacements(
        panes.flatMap(({ tab, pane }) => {
          const slot = [...root.querySelectorAll<HTMLElement>('[data-preview-slot]')].find(
            (element) => element.dataset.previewSlot === pane.id
          )
          if (tab?.viewKind !== 'preview' || !slot) return []
          const rect = slot.getBoundingClientRect()
          return [
            {
              key: `${tab.sessionId}:${pane.id}`,
              paneId: pane.id,
              left: rect.left - origin.left,
              top: rect.top - origin.top,
              width: rect.width,
              height: rect.height
            }
          ]
        })
      )
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(root)
    root.querySelectorAll('[data-preview-slot]').forEach((slot) => observer.observe(slot))
    return () => observer.disconnect()
  }, [panes])
  return (
    <>
      {[...visited.current].map(([key, entry]) => {
        const tab = tabs.find((candidate) => candidate.sessionId === entry.sessionId)
        if (!tab) return null
        const placement = placements.find((candidate) => candidate.key === key)
        const shown = activeKeys.has(key) && Boolean(placement)
        return (
          <div
            key={key}
            aria-hidden={!shown}
            inert={!shown}
            className="absolute overflow-hidden bg-surface"
            style={{
              left: placement?.left ?? 0,
              top: placement?.top ?? 0,
              width: placement?.width ?? '100%',
              height: placement?.height ?? '100%',
              visibility: shown ? 'visible' : 'hidden',
              pointerEvents: shown ? 'auto' : 'none',
              zIndex: shown ? 1 : -1
            }}
          >
            <EditorPaneHost
              paneId={entry.paneId}
              tab={tab}
              isActivePane={shown && panes.length > 1 && entry.paneId === focusedPaneId}
              isVisible={shown}
              onSourceSize={(bytes) => reportSize(key, bytes)}
              {...handlers}
            />
          </div>
        )
      })}
    </>
  )
}

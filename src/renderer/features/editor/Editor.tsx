import { paneSelections, PaneViewContext } from './context/PaneViewContext'
import { describeMarkdownAdmissionFailure } from '@shared/documentAdmission'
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
import { TabBar } from './components/TabBar'
import { FilePicker } from './components/FilePicker'
import { UnsupportedFileView } from './components/UnsupportedFileView'
import {
  PreviewPane,
  planRetainedPreviews,
  releasePreviewSource,
  RETAINED_PREVIEW_LIMITS,
  type PreviewResourceReport
} from './components/preview'
import { isCsvBusy } from '../spreadsheet'
import { DatabaseViewContainer } from '../database'
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  useToast,
  ViewErrorBoundary,
  ViewErrorFallback
} from '@renderer/shared/components'
import { useDatabaseOperations } from '../explorer/hooks/useDatabaseOperations'
import { useWorkspaceStore } from '../explorer/stores/workspaceStore'
import { useFavoritesStore } from '../explorer/stores/favoritesStore'
import { useTabBridge } from './hooks/useTabBridge'
import { useTabPersistence } from './hooks/useTabPersistence'
import { useAutoSave } from './hooks/useAutoSave'
import { describeUnsavedOutcome, runAfterSave, saveTabSession } from './services/tabSaveService'
import { finishLinkUpdate, saveNotesBeforeMove } from './services/linkUpdates'
import {
  BacklinksSection,
  scrollIntoViewNextFrame,
  useNoteBacklinks
} from './components/backlinks/BacklinksSection'
import { usePageOpenRequests } from './hooks/usePageOpenRequests'
import { useOpenTabDiskCheck } from './hooks/useOpenTabDiskCheck'
import { useExternalFileSync } from './hooks/useExternalFileSync'
import { useOrphanTabs } from './hooks/useOrphanTabs'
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
  const [pickerInitialQuery, setPickerInitialQuery] = useState('')
  const [showFilePicker, setShowFilePicker] = useState(false)

  useEffect(
    () =>
      useTabStore.subscribe((state) => {
        const keys = new Set(
          state.viewGroups.flatMap((view) =>
            view.panes.flatMap((pane) =>
              state.tabs
                .filter((tab) => tab.id === pane.activeTabId)
                .map((tab) => `${tab.sessionId}:${pane.id}`)
            )
          )
        )
        for (const entry of state.recentlyClosedViews)
          for (const pane of entry.view.panes) {
            const document = entry.documents.find((tab) => tab.id === pane.activeTabId)
            if (document) keys.add(`${document.sessionId}:${pane.id}`)
          }
        for (const key of paneSelections.keys()) if (!keys.has(key)) paneSelections.delete(key)
      }),
    []
  )

  // Global keyboard shortcuts (⌘N, ⌘P/⌘O, ⌘W, ⌘⇧T, ⌘[, ⌘], ⌘1-9)
  useGlobalShortcuts({
    onOpenFilePicker: useCallback((commandMode?: boolean) => {
      setPickerInitialQuery(commandMode ? '>' : '')
      setShowFilePicker(true)
    }, [])
  })

  // Bridge: explorer file selection → tab store
  useTabBridge()
  // Persist/restore tab sessions to .maek/tabs.json
  useTabPersistence()
  // Auto-save dirty tabs on debounce, tab switch, blur, and beforeunload
  useAutoSave()
  // Detect external file modifications and sync open tabs
  useExternalFileSync()
  useOpenTabDiskCheck()
  usePageOpenRequests()
  // Mark tabs whose file was deleted/moved outside the app.
  useOrphanTabs()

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
        await saveNotesBeforeMove()
        const renamed = await runAfterSave(tab.sessionId, async () => {
          const result = await window.api.moveFile(oldPath, newPath)
          if (!result.success) throw new Error(result.error)
          useTabStore.getState().rebasePaths(oldPath, newPath)
          return result.linksUpdated
        })
        if (renamed.ok) {
          void useFavoritesStore.getState().rebasePath(oldPath, newPath)
          await finishLinkUpdate(renamed.value, (linkMessage) => showToast(linkMessage, 'info'))
        } else message = describeUnsavedOutcome(renamed.outcome)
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
      {showFilePicker && (
        <FilePicker
          targetPane={
            useTabStore.getState().activeTabId === null
              ? {
                  viewId: useTabStore.getState().activeViewGroupId,
                  paneId: useTabStore.getState().activePaneId
                }
              : undefined
          }
          initialQuery={pickerInitialQuery}
          onClose={() => setShowFilePicker(false)}
        />
      )}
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
          onOpenExisting={() => {
            useTabStore.getState().setActivePane(pane.id)
            onOpenExisting()
          }}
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
  onResources?: (report: PreviewResourceReport) => void
}

function EditorPaneHost(props: EditorPaneHostProps): ReactElement {
  return (
    <PaneViewContext.Provider
      value={props.tab ? `${props.tab.sessionId}:${props.paneId}` : props.paneId}
    >
      <EditorPaneHostContent {...props} />
    </PaneViewContext.Provider>
  )
}

function EditorPaneHostContent({
  paneId,
  tab,
  isActivePane,
  onUpdate,
  onSave,
  onRename,
  onOpenExisting,
  isVisible = true,
  onResources
}: EditorPaneHostProps): ReactElement {
  const handleActivatePane = useCallback(() => {
    useTabStore.getState().setActivePane(paneId)
  }, [paneId])
  const [headerActions, setHeaderActions] = useState<HTMLDivElement | null>(null)
  const isNote = tab ? isEditableMarkdownTab(tab) : false
  const backlinks = useNoteBacklinks(tab && isNote ? tab.id : null)
  const propertiesRef = useRef<HTMLElement>(null)
  const revealProperties = useCallback(() => scrollIntoViewNextFrame(propertiesRef), [])

  if (!tab) {
    return (
      <div
        className={cn(
          'flex h-full min-h-0 w-full min-w-0 overflow-hidden',
          isActivePane && 'outline outline-1 -outline-offset-1 outline-border-gray'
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
        'flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-surface',
        isActivePane && 'outline outline-1 -outline-offset-1 outline-border-gray'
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
          backlinks={isNote ? backlinks : undefined}
          onPropertiesOpened={revealProperties}
        />
        {isEditableMarkdownTab(tab) && <SaveProblemBanner tab={tab} />}
        <div className="min-h-0 flex-1 overflow-hidden">
          {isEditableMarkdownTab(tab) ? (
            <ViewErrorBoundary
              resetKey={`editor:${tab.sessionId}:${paneId}`}
              viewLabel="markdown-editor"
              fallback={({ retry }) => <ViewErrorFallback title="This note" retry={retry} />}
            >
              <EditorPane
                key={tab.id}
                tabId={tab.id}
                initialContent={tab.bodyContent}
                onUpdate={(content) => onUpdate(tab.id, content)}
                onSave={(content) => onSave(tab.id, content)}
                header={
                  tab.frontmatter.hasFrontmatter && (
                    <FrontmatterPanel
                      ref={propertiesRef}
                      tab={tab}
                      onSave={() => void onSave(tab.id, tab.bodyContent)}
                    />
                  )
                }
                footer={<BacklinksSection backlinks={backlinks} />}
              />
            </ViewErrorBoundary>
          ) : tab.viewKind === 'preview' ? (
            // Previews fill the pane edge to edge like Markdown notes (no inset card).
            <div
              className={cn(
                'h-full min-h-0 overflow-hidden',
                tab.previewFormat === 'html' && 'bg-white'
              )}
            >
              <ViewErrorBoundary
                resetKey={`preview:${tab.sessionId}:${paneId}`}
                viewLabel={`preview-${tab.previewFormat ?? 'unknown'}`}
                fallback={({ retry }) => <ViewErrorFallback title="This preview" retry={retry} />}
              >
                <PreviewPane tab={tab} isActive={isVisible} onResources={onResources} />
              </ViewErrorBoundary>
            </div>
          ) : tab.viewKind === 'blocked' ? (
            <UnsupportedFileView
              message={describeMarkdownAdmissionFailure(tab.blockedReason)}
              filePath={tab.id}
            />
          ) : tab.viewKind === 'database' ? (
            <DatabaseViewContainer databaseFolderPath={tab.id} />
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
function samePlacements(a: PreviewPlacement[], b: PreviewPlacement[]): boolean {
  return (
    a.length === b.length &&
    a.every((item, index) => {
      const other = b[index]
      return (
        item.key === other.key &&
        item.paneId === other.paneId &&
        item.left === other.left &&
        item.top === other.top &&
        item.width === other.width &&
        item.height === other.height
      )
    })
  )
}

export function RetainedPreviewLayer({
  panes,
  tabs,
  ...handlers
}: Omit<SplitPaneLayoutProps, 'layout' | 'activePaneId'> & { tabs: TabItem[] }): ReactElement {
  const focusedPaneId = useActivePaneId()
  const [placements, setPlacements] = useState<PreviewPlacement[]>([])
  // Resource reports live in a ref: most updates (a PDF scrolling to new
  // pages) change no eviction decision, so they must not re-render every
  // retained pane. A report that pushes totals over a limit re-plans.
  const visitClock = useRef(0)
  const visited = useRef(new Map<string, { sessionId: string; paneId: string; lastUsed: number }>())
  const reports = useRef(new Map<string, PreviewResourceReport>())
  const [, setPlanVersion] = useState(0)
  const reportResources = useCallback((key: string, report: PreviewResourceReport): void => {
    // Unmounting views report a final zero; a dropped view must stay dropped.
    if (!visited.current.has(key)) return
    const previous = reports.current.get(key)
    if (previous?.source === report.source && previous.renderBytes === report.renderBytes) return
    reports.current.set(key, report)
    const sources = new Set<ArrayBuffer>()
    let renderBytes = 0
    for (const entry of reports.current.values()) {
      if (entry.source) sources.add(entry.source)
      renderBytes += entry.renderBytes
    }
    const sourceBytes = [...sources].reduce((total, source) => total + source.byteLength, 0)
    if (
      sourceBytes > RETAINED_PREVIEW_LIMITS.sourceBytes ||
      sourceBytes + renderBytes > RETAINED_PREVIEW_LIMITS.totalBytes
    )
      setPlanVersion((version) => version + 1)
  }, [])
  const evicted = useRef<
    Array<{ sessionId: string; filePath: string; format: TabItem['previewFormat'] }>
  >([])
  const active = panes.filter((entry) => entry.tab?.viewKind === 'preview')
  const activeKeys = new Set(active.map(({ tab, pane }) => `${tab!.sessionId}:${pane.id}`))
  for (const [key, entry] of visited.current)
    if (!tabs.some((tab) => tab.sessionId === entry.sessionId && tab.viewKind === 'preview')) {
      visited.current.delete(key)
      reports.current.delete(key)
    }
  for (const { tab, pane } of active) {
    const key = `${tab!.sessionId}:${pane.id}`
    visited.current.set(key, {
      sessionId: tab!.sessionId,
      paneId: pane.id,
      lastUsed: ++visitClock.current
    })
  }
  const plan = planRetainedPreviews(
    [...visited.current].map(([key, entry]) => {
      const tab = tabs.find((candidate) => candidate.sessionId === entry.sessionId)
      return {
        key,
        format: tab?.previewFormat ?? null,
        lastUsed: entry.lastUsed,
        active: activeKeys.has(key),
        // An unsaved or saving CSV keeps its view; the session also holds the draft.
        pinned: tab?.previewFormat === 'csv' && isCsvBusy(tab.id),
        report: reports.current.get(key)
      }
    })
  )
  for (const key of plan.evict) {
    const entry = visited.current.get(key)
    const tab = entry && tabs.find((candidate) => candidate.sessionId === entry.sessionId)
    visited.current.delete(key)
    reports.current.delete(key)
    if (entry && tab)
      evicted.current.push({
        sessionId: entry.sessionId,
        filePath: tab.id,
        format: tab.previewFormat
      })
  }
  // Evicted views also drop their cached source unless another pane still shows the file.
  useEffect(() => {
    const pending = evicted.current
    evicted.current = []
    for (const item of pending) {
      const stillShown = [...visited.current.values()].some(
        (entry) => entry.sessionId === item.sessionId
      )
      if (!stillShown) releasePreviewSource(item.filePath, item.format)
    }
  })
  const overBudget = plan.overBudget
  useEffect(() => {
    if (overBudget)
      console.warn(
        '[RetainedPreviewLayer] Views that cannot be evicted exceed the preview memory budget',
        { sourceBytes: plan.sourceBytes, totalBytes: plan.totalBytes }
      )
    // Log once per transition into the over-budget state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overBudget])
  const hasActivePreview = active.length > 0
  useLayoutEffect(() => {
    // Without a shown preview there is nothing to place; skip observers and
    // DOM reads entirely, and clear stale placements once.
    if (!hasActivePreview) {
      setPlacements((current) => (current.length === 0 ? current : []))
      return
    }
    const root = document.getElementById('editor-content-area')
    if (!root) return
    const measure = (): void => {
      const origin = root.getBoundingClientRect()
      const slots = new Map(
        [...root.querySelectorAll<HTMLElement>('[data-preview-slot]')].map((element) => [
          element.dataset.previewSlot,
          element
        ])
      )
      const next = panes.flatMap(({ tab, pane }) => {
        const slot = slots.get(pane.id)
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
      setPlacements((current) => (samePlacements(current, next) ? current : next))
    }
    // The first placement is measured synchronously before paint so a newly
    // shown preview does not flash at the wrong position.
    measure()
    let frame: number | null = null
    const observer = new ResizeObserver(() => {
      if (frame === null)
        frame = requestAnimationFrame(() => {
          frame = null
          measure()
        })
    })
    observer.observe(root)
    root.querySelectorAll('[data-preview-slot]').forEach((slot) => observer.observe(slot))
    return () => {
      observer.disconnect()
      if (frame !== null) cancelAnimationFrame(frame)
    }
  }, [panes, hasActivePreview])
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
            data-retained-preview={key}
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
              onResources={(report) => reportResources(key, report)}
              {...handlers}
            />
          </div>
        )
      })}
    </>
  )
}

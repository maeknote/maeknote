import { useCallback, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { useGlobalShortcuts } from './hooks/useGlobalShortcuts'
import { FilePlus, FileText, FolderOpen } from 'lucide-react'
import { useLayout } from '@renderer/context'
import { EditorPane } from './components/EditorPane'
import { FrontmatterPanel } from './components/FrontmatterPanel'
import { TitleBar } from './components/TitleBar'
import { FileHeaderSlotProvider } from './components/file-header/FileHeaderSlot'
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
import { useAutoSave, useAutoSaveStore, SAVED_DISPLAY_DURATION } from './hooks/useAutoSave'
import { useExternalFileSync } from './hooks/useExternalFileSync'
import {
  useActivePaneId,
  useSplitLayout,
  useSplitPanes,
  useTabStore,
  useTabs
} from './stores/tabStore'
import {
  composeMarkdownFile,
  getTabSavePath,
  hasSemanticChangeFromDisk,
  isEditableMarkdownTab
} from './utils/frontmatter'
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

  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const handleSave = useCallback(async (tabId: string, content: string) => {
    const currentTab = useTabStore.getState().tabs.find((tab) => tab.id === tabId)
    if (!currentTab || !isEditableMarkdownTab(currentTab)) return
    if (currentTab.bodyContent !== content) {
      useTabStore.getState().updateBodyContent(tabId, content)
    }

    // Re-read the tab after the potential body update so the semantic-change check sees
    // the most recent state.
    const tabForSave = useTabStore.getState().tabs.find((tab) => tab.id === tabId) ?? currentTab

    // No semantic change vs disk → only re-align baseline, don't touch the file.
    if (!hasSemanticChangeFromDisk(tabForSave)) {
      useTabStore.getState().markSaved(tabId)
      return
    }

    const nextContent = composeMarkdownFile(
      tabForSave.frontmatter.raw,
      content,
      tabForSave.frontmatter.lineEnding
    )

    const { setStatus } = useAutoSaveStore.getState()
    setStatus('saving')
    const result = await window.api.writeFile(getTabSavePath(tabForSave), nextContent)
    if (result.success) {
      useTabStore.getState().markSaved(tabId)
      useTabStore.getState().setDiskFileContent(tabId, nextContent)
      setStatus('saved')
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
      savedTimerRef.current = setTimeout(() => setStatus('idle'), SAVED_DISPLAY_DURATION)
    } else {
      setStatus('idle')
    }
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

      const result = await window.api.moveFile(oldPath, newPath)
      if (result.success) {
        useTabStore.getState().rebasePaths(oldPath, newPath)
      } else {
        // The header rolls the name back when this throws.
        showToast(result.error, 'error')
        throw new Error(result.error)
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

function SplitPaneLayout({
  layout,
  panes,
  activePaneId,
  onUpdate,
  onSave,
  onRename,
  onOpenExisting
}: SplitPaneLayoutProps): ReactElement {
  const renderPane = ({
    pane,
    tab
  }: {
    pane: EditorSplitPane
    tab: TabItem | null
  }): ReactElement => (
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
  )

  if (layout === 'single') {
    return (
      <div className="min-h-0 flex-1 overflow-hidden">{panes[0] ? renderPane(panes[0]) : null}</div>
    )
  }

  if (layout === 'grid-2x2') {
    return (
      <ResizablePanelGroup
        key={layout}
        orientation="vertical"
        className="min-h-0 flex-1 overflow-hidden"
      >
        {[0, 2].map((startIndex, rowIndex) => (
          <ResizablePaneSlot key={startIndex} showHandle={rowIndex > 0} defaultSize={50}>
            <ResizablePanelGroup orientation="horizontal" className="min-h-0">
              {[startIndex, startIndex + 1].map((paneIndex, columnIndex) => (
                <ResizablePaneSlot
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
      key={layout}
      orientation={orientation}
      className="min-h-0 flex-1 overflow-hidden"
    >
      {panes.slice(0, paneCount).map((pane, index) => (
        <ResizablePaneSlot key={pane.pane.id} showHandle={index > 0} defaultSize={defaultSize}>
          {renderPane(pane)}
        </ResizablePaneSlot>
      ))}
    </ResizablePanelGroup>
  )
}

interface ResizablePaneSlotProps {
  showHandle: boolean
  defaultSize: number
  children: ReactNode
}

function ResizablePaneSlot({
  showHandle,
  defaultSize,
  children
}: ResizablePaneSlotProps): ReactElement {
  return (
    <>
      {showHandle && <ResizableHandle className="hover:bg-surface-overlay" />}
      <ResizablePanel defaultSize={defaultSize} minSize="120px" className="h-full min-h-0 min-w-0">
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
}

function EditorPaneHost({
  paneId,
  tab,
  isActivePane,
  onUpdate,
  onSave,
  onRename,
  onOpenExisting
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
                <PreviewPane tab={tab} />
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

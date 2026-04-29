import { useCallback, useRef, useState, type ReactElement } from 'react'
import { useGlobalShortcuts } from './hooks/useGlobalShortcuts'
import { FileText, FilePlus, FolderOpen } from 'lucide-react'
import { useLayout } from '@renderer/context'
import { EditorPane } from './components/EditorPane'
import { Breadcrumb } from './components/Breadcrumb'
import { FrontmatterPanel } from './components/FrontmatterPanel'
import { TitleBar } from './components/TitleBar'
import { TabBar, createNewNote } from './components/TabBar'
import { FilePicker } from './components/FilePicker'
import { UnsupportedFileView } from './components/UnsupportedFileView'
import { PreviewPane } from './components/preview'
import { DatabaseViewContainer } from '../database'
import { useDatabaseOperations } from '../explorer/hooks/useDatabaseOperations'
import { useWorkspaceStore } from '../explorer/stores/workspaceStore'
import { useTabBridge } from './hooks/useTabBridge'
import { useTabPersistence } from './hooks/useTabPersistence'
import { useAutoSave, useAutoSaveStore, SAVED_DISPLAY_DURATION } from './hooks/useAutoSave'
import { useExternalFileSync } from './hooks/useExternalFileSync'
import { useActiveTab, useTabStore } from './stores/tabStore'
import { composeMarkdownFile, hasSemanticChangeFromDisk } from './utils/frontmatter'

export function Editor(): ReactElement {
  const { isLeftCollapsed, isRightCollapsed, toggleLeft, toggleRight } = useLayout()
  const activeTab = useActiveTab()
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

  // Editor content handlers wired to tabStore
  const handleUpdate = useCallback(
    (content: string) => {
      if (activeTab?.viewKind === 'editor') {
        useTabStore.getState().updateBodyContent(activeTab.id, content)
      }
    },
    [activeTab]
  )

  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const handleSave = useCallback(
    async (content: string) => {
      if (!activeTab || activeTab.viewKind !== 'editor') return
      const currentTab =
        useTabStore.getState().tabs.find((tab) => tab.id === activeTab.id) ?? activeTab
      if (currentTab.bodyContent !== content) {
        useTabStore.getState().updateBodyContent(activeTab.id, content)
      }

      // Re-read the tab after the potential body update so the semantic-change check sees
      // the most recent state.
      const tabForSave =
        useTabStore.getState().tabs.find((tab) => tab.id === activeTab.id) ?? currentTab

      // No semantic change vs disk → only re-align baseline, don't touch the file.
      if (!hasSemanticChangeFromDisk(tabForSave)) {
        useTabStore.getState().markSaved(activeTab.id)
        return
      }

      const nextContent = composeMarkdownFile(
        tabForSave.frontmatter.raw,
        content,
        tabForSave.frontmatter.lineEnding
      )

      const { setStatus } = useAutoSaveStore.getState()
      setStatus('saving')
      const result = await window.api.writeFile(activeTab.id, nextContent)
      if (result.success) {
        useTabStore.getState().markSaved(activeTab.id)
        useTabStore.getState().setDiskFileContent(activeTab.id, nextContent)
        setStatus('saved')
        if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
        savedTimerRef.current = setTimeout(() => setStatus('idle'), SAVED_DISPLAY_DURATION)
      } else {
        setStatus('idle')
      }
    },
    [activeTab]
  )

  const { renameDatabase } = useDatabaseOperations()

  const handleRename = useCallback(
    async (newFileName: string) => {
      if (!activeTab) return

      // Database tabs go through the dedicated rename flow that keeps the SQLite
      // registry, the file tree, and any open tabs in sync with the disk rename.
      if (activeTab.viewKind === 'database') {
        const { rootPath, databases } = useWorkspaceStore.getState()
        if (!rootPath) throw new Error('No workspace open')
        const target = databases.find((d) => {
          const rel = d.folderPath.split('/').filter(Boolean).join('/')
          const abs = rel ? `${rootPath}/${rel}` : rootPath
          return abs === activeTab.id
        })
        if (!target) throw new Error('Database not found in registry')
        const result = await renameDatabase(target.id, newFileName)
        if (result === null) throw new Error('Rename failed')
        return
      }

      const oldPath = activeTab.id
      const dir = oldPath.substring(0, oldPath.lastIndexOf('/'))
      const newPath = dir + '/' + newFileName

      if (oldPath === newPath) return

      const result = await window.api.moveFile(oldPath, newPath)
      if (result.success) {
        useTabStore.getState().rebasePaths(oldPath, newPath)
      } else {
        throw new Error(result.error)
      }
    },
    [activeTab, renameDatabase]
  )

  return (
    <div className="h-full flex flex-col bg-surface">
      {/* Tab Bar */}
      <TabBar
        isLeftCollapsed={isLeftCollapsed}
        isRightCollapsed={isRightCollapsed}
        toggleLeft={toggleLeft}
        toggleRight={toggleRight}
      />

      {/* Editor content */}
      <div id="editor-content-area" className="relative flex-1 overflow-hidden flex flex-col">
        {activeTab ? (
          <>
            <TitleBar tab={activeTab} onRename={handleRename} />
            <Breadcrumb tab={activeTab} />
            <div className="flex-1 overflow-hidden">
              {activeTab.viewKind === 'editor' ? (
                <div className="flex h-full flex-col overflow-hidden">
                  {activeTab.frontmatter.hasFrontmatter && (
                    <FrontmatterPanel
                      tab={activeTab}
                      onSave={() => void handleSave(activeTab.bodyContent)}
                    />
                  )}
                  <div className="flex-1 overflow-hidden">
                    <EditorPane
                      key={activeTab.id}
                      tabId={activeTab.id}
                      initialContent={activeTab.bodyContent}
                      onUpdate={handleUpdate}
                      onSave={handleSave}
                    />
                  </div>
                </div>
              ) : activeTab.viewKind === 'preview' ? (
                <div className="flex h-full flex-col overflow-hidden px-3 pb-3 pt-2">
                  <div className="glass-surface h-full overflow-hidden">
                    <PreviewPane tab={activeTab} />
                  </div>
                </div>
              ) : activeTab.viewKind === 'database' ? (
                <DatabaseViewContainer databaseFolderPath={activeTab.id} />
              ) : (
                <UnsupportedFileView />
              )}
            </div>
          </>
        ) : (
          <EmptyState onCreateNote={createNewNote} onOpenExisting={() => setShowFilePicker(true)} />
        )}
      </div>

      {/* File picker modal (for EmptyState) */}
      {showFilePicker && <FilePicker onClose={() => setShowFilePicker(false)} />}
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

import { useCallback, useState } from 'react'
import { FileText, FilePlus, FolderOpen } from 'lucide-react'
import { useLayout } from '@renderer/context'
import { EditorPane } from './components/EditorPane'
import { Breadcrumb } from './components/Breadcrumb'
import { TitleBar } from './components/TitleBar'
import { TabBar, createNewNote } from './components/TabBar'
import { FilePicker } from './components/FilePicker'
import { useTabBridge } from './hooks/useTabBridge'
import { useTabPersistence } from './hooks/useTabPersistence'
import { useActiveTab, useTabStore } from './stores/tabStore'

export function Editor() {
  const { isLeftCollapsed, isRightCollapsed, toggleLeft, toggleRight } = useLayout()
  const activeTab = useActiveTab()
  const [showFilePicker, setShowFilePicker] = useState(false)

  // Bridge: explorer file selection → tab store
  useTabBridge()
  // Persist/restore tab sessions to .maek/tabs.json
  useTabPersistence()

  // Editor content handlers wired to tabStore
  const handleUpdate = useCallback(
    (content: string) => {
      if (activeTab) {
        useTabStore.getState().updateContent(activeTab.id, content)
      }
    },
    [activeTab]
  )

  const handleSave = useCallback(
    async (content: string) => {
      if (!activeTab) return
      const result = await window.api.writeFile(activeTab.id, content)
      if (result.success) {
        useTabStore.getState().markSaved(activeTab.id, content)
      }
    },
    [activeTab]
  )

  const handleRename = useCallback(
    async (newFileName: string) => {
      if (!activeTab) return
      const oldPath = activeTab.id
      const dir = oldPath.substring(0, oldPath.lastIndexOf('/'))
      const newPath = dir + '/' + newFileName

      if (oldPath === newPath) return

      const result = await window.api.moveFile(oldPath, newPath)
      if (result.success) {
        useTabStore.getState().renameTab(oldPath, newPath, newFileName)
      } else {
        throw new Error(result.error)
      }
    },
    [activeTab]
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
      <div className="flex-1 overflow-hidden flex flex-col">
        {activeTab ? (
          <>
            <TitleBar tab={activeTab} onRename={handleRename} />
            <Breadcrumb tab={activeTab} />
            <div className="flex-1 overflow-hidden">
              <EditorPane
                key={activeTab.id}
                initialContent={activeTab.content}
                onUpdate={handleUpdate}
                onSave={handleSave}
              />
            </div>
          </>
        ) : (
          <EmptyState
            onCreateNote={createNewNote}
            onOpenExisting={() => setShowFilePicker(true)}
          />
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

function EmptyState({ onCreateNote, onOpenExisting }: EmptyStateProps) {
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

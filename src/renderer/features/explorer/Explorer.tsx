import type { ReactElement } from 'react'
import { useCallback, useEffect, useState } from 'react'
import { FolderOpen, Loader2, RefreshCw, Search, Settings } from 'lucide-react'
import { PanelIcon, useToast } from '@renderer/shared/components'
import { useLayout } from '@renderer/context'
import { basename } from '@renderer/lib/pathUtils'
import { FolderSelector } from './components/FolderSelector'
import { FileTree } from './components/FileTree'
import { TreeContainer } from './components/TreeContainer'
import { ExplorerCreateButton } from './components/ExplorerCreateButton'
import { ExplorerContextMenu, type ContextMenuActionId } from './components/context-menu'
// File path import (not the editor barrel) keeps explorer free of an import cycle.
import { FilePicker } from '../editor/components/FilePicker'
import type { DatabaseViewType } from '@shared/types'
import { useOpenDirectory } from './hooks/useOpenDirectory'
import { useFileWatcher } from './hooks/useFileWatcher'
import { useDatabaseRegistry } from './hooks/useDatabaseRegistry'
import { useFileOperations } from './hooks/useFileOperations'
import { useDatabaseOperations } from './hooks/useDatabaseOperations'
import { useMeetingNoteOperations } from '../meeting-notes'
import {
  useWorkspaceStore,
  useFiles,
  useRootPath,
  useRootName,
  useWorkspaceRestoring
} from './stores/workspaceStore'
import { useFolderAppearanceStore } from './stores/folderAppearanceStore'
import { useSettingsStore, useMaekWorkspaces } from '../settings'
import {
  prepareWindowWorkspaceContext,
  saveTabsBeforeWorkspaceSwitch
} from './utils/workspaceContext'
import { resolveCreateTargetDir } from './utils/createTargetDir'
import type { FileNode } from './types'
import type { MaekWorkspace } from '@shared/types'

export function Explorer(): ReactElement {
  const { toggleLeft } = useLayout()
  const { openDirectory, isLoading, error } = useOpenDirectory()

  // Store selectors (optimized re-renders)
  const files = useFiles()
  const rootPath = useRootPath()
  const rootName = useRootName()
  const isRestoring = useWorkspaceRestoring()
  const maekWorkspaces = useMaekWorkspaces()

  // Store actions
  const setWorkspace = useWorkspaceStore((s) => s.setWorkspace)
  const setSelectedFile = useWorkspaceStore((s) => s.setSelectedFile)
  const rescanWorkspace = useWorkspaceStore((s) => s.rescanWorkspace)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [showFilePicker, setShowFilePicker] = useState(false)
  const addMaekWorkspace = useSettingsStore((s) => s.addMaekWorkspace)
  const removeMaekWorkspace = useSettingsStore((s) => s.removeMaekWorkspace)
  const { showToast } = useToast()

  // File operations for root-level actions
  const { createNewFileInContext, createNewFolderInContext, pasteFile } = useFileOperations()
  const { createDatabase } = useDatabaseOperations()
  const { createMeetingNote } = useMeetingNoteOperations()

  // Empty state context menu
  const [emptyContextMenu, setEmptyContextMenu] = useState<{ x: number; y: number } | null>(null)

  const handleEmptyContextMenu = useCallback((e: React.MouseEvent): void => {
    e.preventDefault()
    setEmptyContextMenu({ x: e.clientX, y: e.clientY })
  }, [])

  const handleEmptyContextMenuAction = useCallback(
    async (actionId: ContextMenuActionId): Promise<void> => {
      switch (actionId) {
        case 'newFile':
          await createNewFileInContext()
          break
        case 'newFolder':
          await createNewFolderInContext()
          break
        case 'newDatabase':
          await createDatabase(rootPath)
          break
        case 'newMeetingNote':
          await createMeetingNote(rootPath)
          break
        case 'paste':
          if (rootPath) await pasteFile(rootPath)
          break
      }
    },
    [
      createNewFileInContext,
      createNewFolderInContext,
      createDatabase,
      createMeetingNote,
      pasteFile,
      rootPath
    ]
  )

  const handleEmptyCreateDatabase = useCallback(
    async (viewType: DatabaseViewType) => {
      await createDatabase(rootPath, viewType)
    },
    [createDatabase, rootPath]
  )

  // Start file watcher when workspace changes
  useFileWatcher()
  // Load database registry for the current workspace
  useDatabaseRegistry()

  useEffect(() => {
    if (!rootPath) {
      useFolderAppearanceStore.getState().clear()
      return
    }
    void useFolderAppearanceStore.getState().load(rootPath)
  }, [rootPath])

  // Leaving a workspace closes its tabs; never do that over unsaved edits.
  const confirmTabsSaved = async (nextRootPath: string | null): Promise<boolean> => {
    const saved = await saveTabsBeforeWorkspaceSwitch(nextRootPath ?? '')
    if (!saved) {
      showToast('Some notes could not be saved. Resolve them before switching workspaces.', 'error')
    }
    return saved
  }

  const handleOpenFolder = async (): Promise<void> => {
    if (!(await confirmTabsSaved(null))) return
    const result = await openDirectory()
    if (result) {
      // Initialize .maek folder and register workspace
      const initResult = await window.api.initMaek(result.rootPath)
      if (initResult.success) {
        const workspace = { path: result.rootPath, name: basename(result.rootPath) }
        await window.api.registerWorkspace(workspace)
        addMaekWorkspace(workspace)
      }
      await prepareWindowWorkspaceContext(result.rootPath)
      setWorkspace(result)
    }
  }

  const handleSelectWorkspace = async (workspace: MaekWorkspace): Promise<void> => {
    try {
      if (!(await confirmTabsSaved(workspace.path))) return
      const result = await window.api.openWorkspacePath(workspace.path)
      if (result.success) {
        // Initialize .maek folder if not exists
        const initResult = await window.api.initMaek(workspace.path)
        if (initResult.success) {
          const ws = { path: workspace.path, name: basename(workspace.path) }
          await window.api.registerWorkspace(ws)
          addMaekWorkspace(ws)
        }
        await prepareWindowWorkspaceContext(result.data.rootPath)
        setWorkspace(result.data)
        await window.api.setLastWorkspace(workspace.path)
      } else if (result.invalidPath) {
        removeMaekWorkspace(workspace.path)
        showToast('Folder not found. It has been removed from the list.', 'info')
      }
    } catch (err) {
      console.error('Failed to open workspace:', err)
    }
  }

  const handleFileSelect = (node: FileNode | null): void => {
    setSelectedFile(node)
  }

  const handleCreateFileFromContext = useCallback(() => {
    void createNewFileInContext()
  }, [createNewFileInContext])

  const handleCreateFolderFromContext = useCallback(() => {
    void createNewFolderInContext()
  }, [createNewFolderInContext])

  const handleCreateDatabaseFromHeader = useCallback(
    (viewType?: DatabaseViewType) => {
      void createDatabase(rootPath, viewType)
    },
    [createDatabase, rootPath]
  )

  const handleCreateMeetingNoteFromHeader = useCallback(() => {
    const { rootPath, files, createContextDir } = useWorkspaceStore.getState()
    void createMeetingNote(resolveCreateTargetDir({ rootPath, files, createContextDir }))
  }, [createMeetingNote])

  const handleRefreshTree = useCallback(async (): Promise<void> => {
    if (isRefreshing) return
    setIsRefreshing(true)
    try {
      const result = await rescanWorkspace()
      if (result.success) {
        showToast(`Refreshed: ${result.total ?? 0} items`, 'success')
      } else {
        showToast(result.error ?? 'Refresh failed', 'error')
      }
    } finally {
      setIsRefreshing(false)
    }
  }, [isRefreshing, rescanWorkspace, showToast])

  // Derived state
  const hasWorkspace = rootPath !== null
  const hasFiles = files.length > 0

  return (
    <div className="h-full flex flex-col">
      {/* Header - aligned with Mac traffic lights */}
      <div
        className="h-[38px] pl-[78px] pr-2 flex items-center justify-end shrink-0"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        <button
          onClick={toggleLeft}
          className="sidebar-toggle-button"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          aria-label="Close sidebar"
        >
          <PanelIcon side="left" isExpanded={true} size={16} />
        </button>
      </div>

      {/* Folder Selector */}
      <div className="px-3 pb-1 shrink-0">
        <FolderSelector
          currentFolderName={rootName}
          currentFolderPath={rootPath}
          workspaces={maekWorkspaces}
          onOpenFolder={handleOpenFolder}
          onSelectWorkspace={handleSelectWorkspace}
          isLoading={isLoading}
        />
      </div>

      {hasWorkspace && (
        <>
          {/* Search + Add new */}
          <div className="px-3 pb-2 space-y-1 shrink-0">
            <button
              type="button"
              onClick={() => setShowFilePicker(true)}
              className="w-full h-8 px-2 rounded-md flex items-center gap-2 text-sm text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
            >
              <Search size={15} className="shrink-0" />
              <span>Search</span>
            </button>
            <ExplorerCreateButton
              onCreateNote={handleCreateFileFromContext}
              onCreateDatabase={handleCreateDatabaseFromHeader}
              onCreateMeetingNote={handleCreateMeetingNoteFromHeader}
              onCreateFolder={handleCreateFolderFromContext}
            />
          </div>

          {/* Files header */}
          <div className="h-8 pl-5 pr-3 flex items-center justify-between shrink-0 text-sm font-semibold tracking-wide text-muted-text">
            <span>Files</span>
            <button
              onClick={() => void handleRefreshTree()}
              disabled={isRefreshing}
              className="icon-button w-6 h-6 disabled:opacity-50 disabled:cursor-not-allowed"
              aria-label="Refresh folder tree"
              title="Refresh"
            >
              <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : undefined} />
            </button>
          </div>
        </>
      )}

      {/* Main Content Area - TreeContainer provides adaptive padding and sizing */}
      <TreeContainer>
        {/* Restoring State */}
        {isRestoring && (
          <div className="flex flex-col items-center justify-center h-full text-muted-text">
            <Loader2 className="w-6 h-6 animate-spin mb-2" />
            <p className="text-sm">Restoring workspace...</p>
          </div>
        )}

        {/* Error State */}
        {!isRestoring && error && !isLoading && (
          <div className="flex flex-col items-center justify-center h-full text-muted-text">
            <p className="text-sm text-red-500 text-center">{error}</p>
            <button
              onClick={handleOpenFolder}
              className="mt-2 text-sm text-maek-red hover:underline"
            >
              Try again
            </button>
          </div>
        )}

        {/* Empty State - No folder selected */}
        {!isRestoring && !hasWorkspace && !error && (
          <div className="flex flex-col items-center justify-center h-full text-muted-text">
            <FolderOpen className="w-10 h-10 mb-3 opacity-40" />
            <p className="text-sm text-center mb-3">No folder open</p>
            <button
              onClick={handleOpenFolder}
              className="px-4 py-2 text-sm bg-maek-red text-white rounded-lg hover:bg-maek-red/90 transition-colors"
            >
              Open Folder
            </button>
          </div>
        )}

        {/* File Tree - Workspace loaded */}
        {!isRestoring && hasWorkspace && (
          <>
            {hasFiles ? (
              <FileTree data={files} rootPath={rootPath!} onSelect={handleFileSelect} />
            ) : (
              <div
                className="flex flex-col items-center justify-center h-full text-muted-text"
                onContextMenu={handleEmptyContextMenu}
              >
                <p className="text-sm">No files found</p>

                {emptyContextMenu && (
                  <ExplorerContextMenu
                    position={emptyContextMenu}
                    isDir={true}
                    isRoot={true}
                    hasCopied={false}
                    onAction={handleEmptyContextMenuAction}
                    onCreateDatabase={handleEmptyCreateDatabase}
                    onClose={() => setEmptyContextMenu(null)}
                  />
                )}
              </div>
            )}
          </>
        )}
      </TreeContainer>

      {/* Footer - Settings */}
      <div className="px-3 py-2 shrink-0 flex items-center">
        <button
          onClick={() => useSettingsStore.getState().openSettings()}
          className="icon-button"
          aria-label="Open settings"
          title="Settings"
        >
          <Settings size={16} />
        </button>
      </div>

      {showFilePicker && <FilePicker onClose={() => setShowFilePicker(false)} />}
    </div>
  )
}

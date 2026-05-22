import type { ReactElement } from 'react'
import { useCallback, useEffect, useState } from 'react'
import {
  AudioLines,
  FilePlus,
  FolderOpen,
  FolderPlus,
  Loader2,
  RefreshCw,
  Settings
} from 'lucide-react'
import { PanelIcon, useToast } from '@renderer/shared/components'
import { useLayout } from '@renderer/context'
import { basename } from '@renderer/lib/pathUtils'
import { FolderSelector } from './components/FolderSelector'
import { FileTree } from './components/FileTree'
import { TreeContainer } from './components/TreeContainer'
import { DatabaseButtonWithSubmenu } from './components/DatabaseTypeSubmenu'
import { ExplorerContextMenu, type ContextMenuActionId } from './components/context-menu'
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
import { prepareWindowWorkspaceContext } from './utils/workspaceContext'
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
        case 'paste':
          if (rootPath) await pasteFile(rootPath)
          break
      }
    },
    [createNewFileInContext, createNewFolderInContext, createDatabase, pasteFile, rootPath]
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

  const handleOpenFolder = async (): Promise<void> => {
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
    void createMeetingNote(rootPath)
  }, [createMeetingNote, rootPath])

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
        className="h-[38px] pl-[78px] pr-4 flex items-center justify-end shrink-0"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        <button
          onClick={toggleLeft}
          className="flex items-center justify-center w-8 h-8 rounded-full text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          aria-label="Close sidebar"
        >
          <PanelIcon side="left" isExpanded={true} size={16} />
        </button>
      </div>

      {/* Folder Selector + Action Buttons */}
      <div className="px-3 py-2 shrink-0 flex items-center gap-1 overflow-visible">
        <div className="flex-1 min-w-0">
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
          <div className="flex items-center gap-0.5 shrink-0">
            <div className="relative group">
              <button
                onClick={handleCreateFileFromContext}
                className="flex items-center justify-center w-7 h-7 rounded-md text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
                aria-label="New file"
              >
                <FilePlus className="w-4 h-4" />
              </button>
              <span className="absolute top-full left-1/2 -translate-x-1/2 mt-1.5 px-2 py-1 text-xs text-white bg-neutral-800 dark:bg-neutral-700 rounded-md whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity">
                New File
              </span>
            </div>
            <DatabaseButtonWithSubmenu onCreateDatabase={handleCreateDatabaseFromHeader} />
            <div className="relative group">
              <button
                onClick={handleCreateMeetingNoteFromHeader}
                className="flex items-center justify-center w-7 h-7 rounded-md text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
                aria-label="New meeting note"
              >
                <AudioLines className="w-4 h-4" />
              </button>
              <span className="absolute top-full left-1/2 -translate-x-1/2 mt-1.5 px-2 py-1 text-xs text-white bg-neutral-800 dark:bg-neutral-700 rounded-md whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity">
                New Meeting Note
              </span>
            </div>
            <div className="relative group">
              <button
                onClick={handleCreateFolderFromContext}
                className="flex items-center justify-center w-7 h-7 rounded-md text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
                aria-label="New folder"
              >
                <FolderPlus className="w-4 h-4" />
              </button>
              <span className="absolute top-full right-0 mt-1.5 px-2 py-1 text-xs text-white bg-neutral-800 dark:bg-neutral-700 rounded-md whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity">
                New Folder
              </span>
            </div>
            <div className="relative group">
              <button
                onClick={() => void handleRefreshTree()}
                disabled={isRefreshing}
                className="flex items-center justify-center w-7 h-7 rounded-md text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                aria-label="Refresh folder tree"
              >
                <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              </button>
              <span className="absolute top-full right-0 mt-1.5 px-2 py-1 text-xs text-white bg-neutral-800 dark:bg-neutral-700 rounded-md whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity">
                Refresh
              </span>
            </div>
          </div>
        )}
      </div>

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
      <div className="px-3 py-2 shrink-0 border-t border-default dark:border-white/[0.5] flex items-center gap-1">
        <button
          onClick={() => useSettingsStore.getState().openSettings()}
          className="flex items-center justify-center w-8 h-8 rounded-full text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
          aria-label="Open settings"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </div>
  )
}

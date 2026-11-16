import type { ReactElement } from 'react'
import { useCallback, useEffect, useState } from 'react'
import { FolderOpen, Loader2, RefreshCw, Search, Settings } from 'lucide-react'
import { PanelIcon, useToast } from '@renderer/shared/components'
import { cn } from '@renderer/lib/utils'
import { useLayout } from '@renderer/context'
import { FolderSelector } from './components/FolderSelector'
import { FileTree } from './components/FileTree'
import { TreeContainer } from './components/TreeContainer'
import { ExplorerCreateButton } from './components/ExplorerCreateButton'
import { AllNotesRow } from './components/AllNotesRow'
import { FavoritesList, useVisibleFavorites } from './components/FavoritesSection'
import { ExplorerContextMenu, type ContextMenuActionId } from './components/context-menu'
// File path import (not the editor barrel) keeps explorer free of an import cycle.
import { FilePicker } from '../editor/components/FilePicker'
import type { DatabaseViewType } from '@shared/types'
import { useFileWatcher } from './hooks/useFileWatcher'
import { useTreeSync } from './hooks/useTreeSync'
import { useDatabaseRegistry } from './hooks/useDatabaseRegistry'
import { useFileOperations } from './hooks/useFileOperations'
import { useDatabaseOperations } from './hooks/useDatabaseOperations'
import { useUnifiedSidebarScroll } from './hooks/useUnifiedSidebarScroll'
import { SECTION_HEADER_HEIGHT } from './utils/unifiedScroll'
import {
  useWorkspaceStore,
  useFiles,
  useRootPath,
  useRootName,
  useRootStatus,
  useTreeReady,
  useWorkspaceRestoring
} from './stores/workspaceStore'
import { TreeLoadingState } from './components/TreeLoadingState'
import { LargeFolderHint } from './components/LargeFolderHint'
import { useFolderAppearanceStore } from './stores/folderAppearanceStore'
import { useSettingsStore, useMaekWorkspaces } from '../settings'
import { openWorkspace } from './utils/openWorkspace'
import { useWorkspaceOpenStore } from './stores/workspaceOpenStore'
import { useExplorerSettingsStore } from './stores/explorerSettingsStore'
import { useFavoritesStore } from './stores/favoritesStore'
import { useIsDragging } from './stores/dragStore'
import type { FileNode } from './types'
import type { MaekWorkspace } from '@shared/types'

// Section headers stick to the top of the shared sidebar scroller and stack:
// Favorites first, Files right below it.
const SECTION_HEADER_CLASS =
  'sticky pl-5 pr-3 flex items-center justify-between shrink-0 bg-warm-vellum text-sm font-semibold tracking-wide text-muted-text'

export function Explorer(): ReactElement {
  const { toggleLeft } = useLayout()
  // Only the native picker blocks the selector; while a folder is being read the
  // user may pick another workspace (the newer open wins).
  const isLoading = useWorkspaceOpenStore((s) => s.status === 'running' && s.stage === 'choosing')
  const isOpening = useWorkspaceOpenStore((s) => s.status === 'running')
  const error = useWorkspaceOpenStore((s) => (s.status === 'failed' ? s.error : null))

  // Store selectors (optimized re-renders)
  const files = useFiles()
  const rootPath = useRootPath()
  const rootName = useRootName()
  const rootStatus = useRootStatus()
  const isRestoring = useWorkspaceRestoring()
  const treeReady = useTreeReady()
  const maekWorkspaces = useMaekWorkspaces()

  // Store actions
  const setSelectedFile = useWorkspaceStore((s) => s.setSelectedFile)
  const rescanWorkspace = useWorkspaceStore((s) => s.rescanWorkspace)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [showFilePicker, setShowFilePicker] = useState(false)
  const { showToast } = useToast()

  // File operations for root-level actions
  const { createNewFileInContext, createNewFolderInContext, pasteFile } = useFileOperations()
  const { createDatabase } = useDatabaseOperations()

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
  // Catch what the watcher misses and recover from watcher crashes
  useTreeSync(showToast)
  // Load database registry for the current workspace
  useDatabaseRegistry()

  useEffect(() => {
    if (!rootPath) {
      useFolderAppearanceStore.getState().clear()
      useExplorerSettingsStore.getState().clear()
      useFavoritesStore.getState().clear()
      return
    }
    void useFolderAppearanceStore.getState().load(rootPath)
    void useExplorerSettingsStore.getState().load(rootPath)
    void useFavoritesStore.getState().load(rootPath)
  }, [rootPath])

  const handleOpenFolder = async (): Promise<void> => {
    await openWorkspace()
  }

  const handleSelectWorkspace = async (workspace: MaekWorkspace): Promise<void> => {
    await openWorkspace({
      path: workspace.path,
      onMissing: () => showToast('Folder not found. It has been removed from the list.', 'info')
    })
  }

  const handleFileSelect = useCallback(
    (node: FileNode | null): void => {
      setSelectedFile(node)
    },
    [setSelectedFile]
  )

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
  const favorites = useVisibleFavorites()
  // While a tree item is dragged, an empty Favorites section shows a drop zone.
  const isTreeDragging = useIsDragging()
  const showFavorites = hasWorkspace && (favorites.length > 0 || (isTreeDragging && hasFiles))
  const headerStackHeight = hasWorkspace ? SECTION_HEADER_HEIGHT * (showFavorites ? 2 : 1) : 0
  const sidebarScroll = useUnifiedSidebarScroll(headerStackHeight)

  return (
    <div className="h-full flex flex-col">
      {/* Header - aligned with Mac traffic lights */}
      <div
        className="h-10 pl-[78px] pr-2 flex items-center justify-end shrink-0"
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
        /* Search + Add new */
        <div className="px-3 pb-2 space-y-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowFilePicker(true)}
            className="w-full h-8 px-2 rounded-md flex items-center gap-2 text-sm text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
          >
            <Search size={15} className="shrink-0" />
            <span>Search</span>
          </button>
          <AllNotesRow rootPath={rootPath!} />
          <ExplorerCreateButton
            onCreateNote={handleCreateFileFromContext}
            onCreateDatabase={handleCreateDatabaseFromHeader}
            onCreateFolder={handleCreateFolderFromContext}
          />
        </div>
      )}

      {/* One scroller holds Favorites and Files. Section headers are direct
          children so each stays pinned across the whole scroll range, stacked
          Favorites (top: 0) then Files (top: 32). */}
      <div
        ref={sidebarScroll.scrollRef}
        onScroll={sidebarScroll.onScroll}
        className="explorer-content-scroll flex-1 min-h-0 flex flex-col overflow-y-auto overflow-x-hidden"
      >
        {showFavorites && (
          <>
            <div
              className={cn(SECTION_HEADER_CLASS, 'z-30')}
              style={{ top: 0, height: SECTION_HEADER_HEIGHT }}
            >
              <span>Favorites</span>
            </div>
            <FavoritesList favorites={favorites} rootPath={rootPath!} />
          </>
        )}

        {hasWorkspace && (
          <div
            className={cn(SECTION_HEADER_CLASS, 'z-20')}
            style={{
              top: showFavorites ? SECTION_HEADER_HEIGHT : 0,
              height: SECTION_HEADER_HEIGHT
            }}
          >
            <span>Files</span>
            <div className="flex items-center gap-0.5">
              <button
                onClick={() => void handleRefreshTree()}
                disabled={isRefreshing || !treeReady}
                className="icon-button w-6 h-6 disabled:opacity-50 disabled:cursor-not-allowed"
                aria-label="Refresh folder tree"
              >
                <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : undefined} />
              </button>
            </div>
          </div>
        )}

        {/* Files section body - TreeContainer provides padding and root drop highlight */}
        {hasWorkspace && rootStatus === 'missing' && (
          <div className="mx-3 mb-2 rounded-md border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs leading-snug text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            <p>
              Workspace folder not found. It may have been moved, renamed, or on a disconnected
              drive. Waiting for it to come back.
            </p>
            <button
              onClick={handleOpenFolder}
              className="mt-1.5 text-amber-900 underline underline-offset-2 hover:no-underline dark:text-amber-100"
            >
              Open Folder…
            </button>
          </div>
        )}

        {hasWorkspace && rootStatus === 'ok' && <LargeFolderHint />}

        <TreeContainer>
          {/* Restoring State */}
          {isRestoring && (
            <div className="flex flex-col items-center justify-center flex-1 text-muted-text">
              <Loader2 className="w-6 h-6 animate-spin mb-2" />
              <p className="text-sm">Restoring workspace...</p>
            </div>
          )}

          {/* Error State */}
          {!isRestoring && !hasWorkspace && error && (
            <div className="flex flex-col items-center justify-center flex-1 text-muted-text">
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
          {!isRestoring && !hasWorkspace && !error && !isOpening && (
            <div className="flex flex-col items-center justify-center flex-1 text-muted-text">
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

          {/* Tree still being read (tabs-first open) */}
          {!isRestoring && hasWorkspace && !treeReady && <TreeLoadingState />}

          {/* File Tree - Workspace loaded */}
          {!isRestoring && hasWorkspace && treeReady && (
            <>
              {hasFiles ? (
                <FileTree
                  data={files}
                  rootPath={rootPath!}
                  onSelect={handleFileSelect}
                  scroll={sidebarScroll.tree}
                />
              ) : (
                <div
                  className="flex flex-col items-center justify-center flex-1 text-muted-text"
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
      </div>

      {/* Footer - Settings */}
      <div className="px-3 py-2 shrink-0 flex items-center">
        <button
          onClick={() => useSettingsStore.getState().openSettings()}
          className="icon-button"
          aria-label="Open settings"
        >
          <Settings size={16} />
        </button>
      </div>

      {showFilePicker && <FilePicker onClose={() => setShowFilePicker(false)} />}
    </div>
  )
}

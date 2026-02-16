import { useEffect } from 'react'
import { Bug, FolderOpen, Loader2, Palette, Settings } from 'lucide-react'
import { PanelIcon } from '@renderer/shared/components'
import { useLayout } from '@renderer/context'
import { FolderSelector } from './components/FolderSelector'
import { FileTree } from './components/FileTree'
import { TreeContainer } from './components/TreeContainer'
import { useOpenDirectory } from './hooks/useOpenDirectory'
import { useFileWatcher } from './hooks/useFileWatcher'
import {
  useWorkspaceStore,
  useFiles,
  useRootPath,
  useRootName,
  useWorkspaceRestoring,
} from './stores/workspaceStore'
import { useSettingsStore, useMaekWorkspaces } from '../settings'
import { useDashboardStore } from '@design-dashboard/store'
import { useDevDashboardStore } from '@dev-dashboard/store'
import type { FileNode } from './types'
import type { MaekWorkspace } from '@shared/types'

export function Explorer() {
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
  const setRestoring = useWorkspaceStore((s) => s.setRestoring)

  // Start file watcher when workspace changes
  useFileWatcher()

  // Restore last workspace on mount
  useEffect(() => {
    const restoreLastWorkspace = async () => {
      try {
        const { valid, path } = await window.api.getLastWorkspace()

        if (valid && path) {
          const result = await window.api.openWorkspacePath(path)
          if (result.success) {
            // Initialize .maek folder and register workspace
            const initResult = await window.api.initMaek(path)
            if (initResult.success) {
              await window.api.registerWorkspace({
                path,
                name: initResult.config.name,
              })
            }
            setWorkspace(result.data)
          }
        }
      } catch (err) {
        console.error('Failed to restore workspace:', err)
      } finally {
        setRestoring(false)
      }
    }

    restoreLastWorkspace()
  }, [setWorkspace, setRestoring])

  const handleOpenFolder = async () => {
    const result = await openDirectory()
    if (result) {
      // Initialize .maek folder and register workspace
      const initResult = await window.api.initMaek(result.rootPath)
      console.log('[Explorer] initMaek result:', result.rootPath, initResult)
      if (initResult.success) {
        await window.api.registerWorkspace({
          path: result.rootPath,
          name: initResult.config.name,
        })
      } else {
        console.error('[Explorer] Failed to init .maek:', initResult.error)
      }
      setWorkspace(result)
    }
  }

  const handleSelectWorkspace = async (workspace: MaekWorkspace) => {
    try {
      console.log('[Explorer] handleSelectWorkspace called:', workspace.path)
      const result = await window.api.openWorkspacePath(workspace.path)
      if (result.success) {
        // Initialize .maek folder (was missing - workspace may not have .maek)
        const initResult = await window.api.initMaek(workspace.path)
        console.log('[Explorer] selectWorkspace initMaek result:', initResult)
        if (initResult.success) {
          await window.api.registerWorkspace({
            path: workspace.path,
            name: initResult.config.name,
          })
        }
        setWorkspace(result.data)
        await window.api.setLastWorkspace(workspace.path)
      }
    } catch (err) {
      console.error('Failed to open workspace:', err)
    }
  }

  const handleFileSelect = (node: FileNode | null) => {
    setSelectedFile(node)
  }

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

      {/* Folder Selector */}
      <div className="px-3 py-2 shrink-0">
        <FolderSelector
          currentFolderName={rootName}
          currentFolderPath={rootPath}
          workspaces={maekWorkspaces}
          onOpenFolder={handleOpenFolder}
          onSelectWorkspace={handleSelectWorkspace}
          isLoading={isLoading}
        />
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
              <div className="flex flex-col items-center justify-center h-full text-muted-text">
                <p className="text-sm">No files found</p>
              </div>
            )}
          </>
        )}
      </TreeContainer>

      {/* Footer - Settings & Dashboard */}
      <div className="px-3 py-2 shrink-0 border-t border-default dark:border-white/[0.5] flex items-center gap-1">
        <button
          onClick={() => useSettingsStore.getState().openSettings()}
          className="flex items-center justify-center w-8 h-8 rounded-full text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
          aria-label="Open settings"
        >
          <Settings className="w-4 h-4" />
        </button>
        <button
          onClick={() => useDashboardStore.getState().openDashboard()}
          className="flex items-center justify-center w-8 h-8 rounded-full text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
          aria-label="Open design dashboard"
        >
          <Palette className="w-4 h-4" />
        </button>
        <button
          onClick={() => useDevDashboardStore.getState().openDashboard()}
          className="flex items-center justify-center w-8 h-8 rounded-full text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
          aria-label="Open dev dashboard"
        >
          <Bug className="w-4 h-4" />
        </button>
      </div>
    </div>
  )
}

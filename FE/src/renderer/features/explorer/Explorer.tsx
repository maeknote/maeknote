import { useState, useEffect } from 'react'
import { ChevronFirst, FolderOpen, Loader2 } from 'lucide-react'
import { useLayout } from '@renderer/context'
import { FolderSelector } from './components/FolderSelector'
import { FileTree } from './components/FileTree'
import { useOpenDirectory } from './hooks/useOpenDirectory'
import type { FileNode } from './types'
import type { ScanResult } from '@shared/types'

export function Explorer() {
  const { toggleLeft } = useLayout()
  const { openDirectory, isLoading, error } = useOpenDirectory()

  // Current workspace state
  const [workspace, setWorkspace] = useState<ScanResult | null>(null)
  const [selectedFile, setSelectedFile] = useState<FileNode | null>(null)
  // Session restore state
  const [isRestoring, setIsRestoring] = useState(true)

  // Restore last workspace on mount
  useEffect(() => {
    const restoreLastWorkspace = async () => {
      try {
        const { valid, path } = await window.api.getLastWorkspace()

        if (valid && path) {
          const result = await window.api.openWorkspacePath(path)
          if (result.success) {
            setWorkspace(result.data)
          }
        }
      } catch (err) {
        console.error('Failed to restore workspace:', err)
      } finally {
        setIsRestoring(false)
      }
    }

    restoreLastWorkspace()
  }, [])

  const handleOpenFolder = async () => {
    const result = await openDirectory()
    if (result) {
      setWorkspace(result)
      setSelectedFile(null) // Reset file selection when workspace changes
    }
  }

  const handleFileSelect = (node: FileNode | null) => {
    setSelectedFile(node)
  }

  return (
    <div className="h-full flex flex-col">
      {/* Header - aligned with Mac traffic lights */}
      <div
        className="h-[38px] pl-[78px] pr-4 flex items-center justify-end shrink-0"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        <button
          onClick={toggleLeft}
          className="flex items-center justify-center w-8 h-8 rounded-full text-muted-text hover:text-neutral-ink hover:bg-black/5 transition-colors"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          aria-label="Close sidebar"
        >
          <ChevronFirst className="w-4 h-4" />
        </button>
      </div>

      {/* Folder Selector */}
      <div className="px-3 py-2 shrink-0">
        <FolderSelector
          currentFolderName={workspace?.rootName ?? null}
          onOpenFolder={handleOpenFolder}
          isLoading={isLoading}
        />
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto px-2">
        {/* Restoring State */}
        {isRestoring && (
          <div className="flex flex-col items-center justify-center h-full text-muted-text">
            <Loader2 className="w-6 h-6 animate-spin mb-2" />
            <p className="text-sm">Restoring workspace...</p>
          </div>
        )}

        {/* Error State */}
        {!isRestoring && error && !isLoading && (
          <div className="flex flex-col items-center justify-center h-full text-muted-text px-4">
            <p className="text-sm text-red-500 text-center">{error}</p>
            <button
              onClick={handleOpenFolder}
              className="mt-2 text-sm text-swiss-red hover:underline"
            >
              Try again
            </button>
          </div>
        )}

        {/* Empty State - No folder selected */}
        {!isRestoring && !workspace && !error && (
          <div className="flex flex-col items-center justify-center h-full text-muted-text px-4">
            <FolderOpen className="w-10 h-10 mb-3 opacity-40" />
            <p className="text-sm text-center mb-3">No folder open</p>
            <button
              onClick={handleOpenFolder}
              className="px-4 py-2 text-sm bg-swiss-red text-white rounded-lg hover:bg-swiss-red/90 transition-colors"
            >
              Open Folder
            </button>
          </div>
        )}

        {/* File Tree - Workspace loaded */}
        {!isRestoring && workspace && (
          <>
            {workspace.files.length > 0 ? (
              <FileTree data={workspace.files} onSelect={handleFileSelect} />
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-muted-text">
                <p className="text-sm">No files found</p>
              </div>
            )}
          </>
        )}
      </div>

      {/* Path Display - Shows selected file/folder path or root folder path */}
      {workspace && (
        <div className="px-3 py-2 border-t border-gray-200 shrink-0">
          <p className="text-xs text-muted-text truncate font-mono">
            {selectedFile?.id ?? workspace.rootPath}
          </p>
        </div>
      )}
    </div>
  )
}

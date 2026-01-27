import { useState } from 'react'
import { ChevronFirst } from 'lucide-react'
import { useLayout } from '@renderer/context'
import { MOCK_FOLDERS, MOCK_FILE_SYSTEM } from './mock'
import { FolderSelector } from './components/FolderSelector'
import { FileTree } from './components/FileTree'
import type { Folder, FileNode } from './types'

export function Explorer() {
  const { toggleLeft } = useLayout()
  const [selectedFolder, setSelectedFolder] = useState<Folder>(MOCK_FOLDERS[0])
  const [selectedFile, setSelectedFile] = useState<FileNode | null>(null)

  const handleFolderSelect = (folder: Folder) => {
    setSelectedFolder(folder)
    setSelectedFile(null) // Reset file selection when folder changes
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
          folders={MOCK_FOLDERS}
          selectedFolder={selectedFolder}
          onSelect={handleFolderSelect}
        />
      </div>

      {/* File tree */}
      <div className="flex-1 overflow-y-auto px-2">
        <FileTree data={MOCK_FILE_SYSTEM} onSelect={handleFileSelect} />
      </div>

      {/* Debug: Selected file info (optional, can be removed) */}
      {selectedFile && (
        <div className="px-3 py-2 border-t border-gray-200 shrink-0">
          <p className="text-xs text-muted-text truncate font-mono">{selectedFile.id}</p>
        </div>
      )}
    </div>
  )
}

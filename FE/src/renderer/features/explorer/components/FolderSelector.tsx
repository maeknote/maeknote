import { useState, useRef, useEffect } from 'react'
import { ChevronsUpDown, Folder as FolderIcon } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import type { Folder } from '../types'

interface FolderSelectorProps {
  folders: Folder[]
  selectedFolder: Folder
  onSelect: (folder: Folder) => void
}

export function FolderSelector({ folders, selectedFolder, onSelect }: FolderSelectorProps) {
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  // Close popup when clicking outside
  useEffect(() => {
    if (!isOpen) return

    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [isOpen])

  // Close on escape key
  useEffect(() => {
    if (!isOpen) return

    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false)
      }
    }

    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [isOpen])

  const handleSelect = (folder: Folder) => {
    onSelect(folder)
    setIsOpen(false)
  }

  return (
    <div ref={containerRef} className="relative">
      {/* Trigger Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className={cn(
          'flex items-center gap-2 px-3 py-2 w-full',
          'text-sm text-muted-text hover:bg-black/5 rounded-lg transition-colors',
          'focus:outline-none focus:ring-2 focus:ring-swiss-red/20'
        )}
      >
        <FolderIcon className="w-4 h-4 shrink-0" />
        <span className="truncate flex-1 text-left">{selectedFolder.name}</span>
        <ChevronsUpDown className="w-4 h-4 shrink-0" />
      </button>

      {/* Popup Modal */}
      {isOpen && (
        <div
          className={cn(
            'absolute left-0 right-0 top-full mt-1 z-50',
            'bg-white/70 backdrop-blur-xl rounded-xl shadow-floating',
            'border border-white/60 ring-1 ring-black/5',
            'py-1 max-h-60 overflow-y-auto'
          )}
        >
          {folders.map((folder) => (
            <button
              key={folder.id}
              onClick={() => handleSelect(folder)}
              className={cn(
                'flex items-center gap-2 px-3 py-2 w-full text-left',
                'text-sm hover:bg-black/5 transition-colors',
                folder.id === selectedFolder.id
                  ? 'text-swiss-red bg-swiss-red/10'
                  : 'text-muted-text'
              )}
            >
              <FolderIcon className="w-4 h-4 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="truncate">{folder.name}</div>
                <div className="truncate text-xs text-muted-text/70 font-mono">{folder.path}</div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

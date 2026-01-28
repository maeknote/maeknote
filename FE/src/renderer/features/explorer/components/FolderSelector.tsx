import { useState, useRef, useEffect } from 'react'
import { Folder as FolderIcon, FolderOpen, ChevronsUpDown, FolderPlus } from 'lucide-react'
import { cn } from '@renderer/lib/utils'

interface FolderSelectorProps {
  /** Currently open folder name, or null if none */
  currentFolderName: string | null
  /** Callback to trigger folder open dialog */
  onOpenFolder: () => void
  /** True while opening/scanning a folder */
  isLoading: boolean
}

export function FolderSelector({
  currentFolderName,
  onOpenFolder,
  isLoading,
}: FolderSelectorProps) {
  const [isOpen, setIsOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isOpen])

  // Close dropdown when loading starts (folder is being opened)
  useEffect(() => {
    if (isLoading) {
      setIsOpen(false)
    }
  }, [isLoading])

  const handleOpenFolderClick = () => {
    setIsOpen(false)
    onOpenFolder()
  }

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Trigger Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        disabled={isLoading}
        className={cn(
          'flex items-center gap-2 px-3 py-2 w-full min-w-0',
          'text-sm rounded-lg transition-colors',
          'focus:outline-none focus:ring-2 focus:ring-swiss-red/20',
          isLoading
            ? 'text-muted-text/50 cursor-not-allowed'
            : 'text-muted-text hover:bg-black/5'
        )}
      >
        {/* Icon */}
        {currentFolderName ? (
          <FolderOpen className="w-4 h-4 shrink-0 text-swiss-red" />
        ) : (
          <FolderIcon className="w-4 h-4 shrink-0" />
        )}

        {/* Folder Name or Placeholder */}
        <span className="flex-1 min-w-0 text-left truncate">
          {currentFolderName ? (
            <span className="font-medium text-neutral-ink">{currentFolderName}</span>
          ) : (
            <span className="text-muted-text">Select a folder...</span>
          )}
        </span>

        {/* Up/Down Arrow Icon */}
        <ChevronsUpDown className="w-4 h-4 shrink-0" />
      </button>

      {/* Dropdown Menu */}
      {isOpen && (
        <div
          className={cn(
            'absolute top-full left-0 right-0 mt-1 z-50',
            'bg-white rounded-lg shadow-lg border border-gray-200',
            'py-1 overflow-hidden'
          )}
        >
          {/* Open Folder Option */}
          <button
            onClick={handleOpenFolderClick}
            className={cn(
              'flex items-center gap-2 px-3 py-2 w-full',
              'text-sm text-muted-text hover:bg-black/5 transition-colors',
              'focus:outline-none focus:bg-black/5'
            )}
          >
            <FolderPlus className="w-4 h-4 shrink-0" />
            <span>Open Folder...</span>
          </button>
        </div>
      )}
    </div>
  )
}

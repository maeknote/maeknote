import { Folder as FolderIcon, FolderOpen, Loader2, ChevronsUpDown } from 'lucide-react'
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
  return (
    <div className="flex items-center gap-2">
      {/* Current Folder Display / Open Button */}
      <button
        onClick={onOpenFolder}
        disabled={isLoading}
        className={cn(
          'flex items-center gap-2 px-3 py-2 flex-1 min-w-0',
          'text-sm rounded-lg transition-colors',
          'focus:outline-none focus:ring-2 focus:ring-swiss-red/20',
          isLoading
            ? 'text-muted-text/50 cursor-not-allowed'
            : 'text-muted-text hover:bg-black/5'
        )}
      >
        {/* Icon */}
        {isLoading ? (
          <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
        ) : currentFolderName ? (
          <FolderOpen className="w-4 h-4 shrink-0 text-swiss-red" />
        ) : (
          <FolderIcon className="w-4 h-4 shrink-0" />
        )}

        {/* Folder Name or Placeholder */}
        <span className="flex-1 min-w-0 text-left truncate">
          {isLoading ? (
            <span className="text-muted-text/70">Scanning...</span>
          ) : currentFolderName ? (
            <span className="font-medium text-neutral-ink">{currentFolderName}</span>
          ) : (
            <span className="text-muted-text">Open a folder...</span>
          )}
        </span>

        {/* Up/Down Arrow Icon */}
        <ChevronsUpDown className="w-4 h-4 shrink-0" />
      </button>
    </div>
  )
}

import type { NodeRendererProps } from 'react-arborist'
import { ChevronRight, Folder, FolderOpen, File } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import type { FileNode as FileNodeType } from '../types'

export function FileNode({ node, style, dragHandle }: NodeRendererProps<FileNodeType>) {
  const { data, isOpen, isSelected } = node
  const { name, isDir } = data

  // Determine which icon to show
  const Icon = isDir ? (isOpen ? FolderOpen : Folder) : File

  return (
    <div
      ref={dragHandle}
      style={style}
      className={cn(
        'flex items-center h-7 px-2 cursor-pointer select-none',
        'text-sm transition-colors',
        isSelected ? 'bg-swiss-red/10 text-swiss-red' : 'text-muted-text hover:bg-black/5'
      )}
      onClick={() => node.isInternal && node.toggle()}
    >
      {/* Indent spacer based on depth */}
      <span style={{ width: node.level * 12 }} className="shrink-0" />

      {/* Chevron for folders */}
      <span className="w-4 h-4 flex items-center justify-center shrink-0">
        {isDir && (
          <ChevronRight
            className={cn(
              'w-3 h-3 transition-transform duration-150',
              isOpen && 'rotate-90'
            )}
          />
        )}
      </span>

      {/* File/Folder icon */}
      <Icon className="w-4 h-4 mr-2 shrink-0" />

      {/* File name */}
      <span className="truncate">{name}</span>
    </div>
  )
}

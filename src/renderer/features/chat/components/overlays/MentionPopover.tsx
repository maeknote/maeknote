import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { FileText } from 'lucide-react'
import type { FileNode } from '@shared/types'
import { isChatAttachmentExtensionAllowed } from '@shared/chat-attachment-policy'
import { useWorkspaceStore } from '../../../explorer/stores/workspaceStore'

interface MentionPopoverProps {
  position: { x: number; y: number }
  files: FileNode[]
  focusedIndex: number
  onSelect: (file: FileNode) => void
  onClose: () => void
}

export function MentionPopover({
  position,
  files,
  focusedIndex,
  onSelect,
  onClose
}: MentionPopoverProps) {
  const listRef = useRef<HTMLDivElement>(null)
  const rootPath = useWorkspaceStore((s) => s.rootPath)

  // Scroll focused item into view
  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const item = list.children[focusedIndex] as HTMLElement | undefined
    item?.scrollIntoView({ block: 'nearest' })
  }, [focusedIndex])

  // Close on outside click
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (listRef.current && !listRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [onClose])

  const getRelativePath = (file: FileNode): string => {
    if (!rootPath || !file.parent) return ''
    if (file.parent === rootPath) return ''
    if (file.parent.startsWith(rootPath + '/')) {
      return file.parent.slice(rootPath.length + 1)
    }
    return file.parent
  }

  // Position the popover above the cursor
  const style: React.CSSProperties = {
    position: 'fixed',
    left: `${position.x}px`,
    bottom: `${window.innerHeight - position.y + 4}px`,
    zIndex: 9999
  }

  return createPortal(
    <div
      ref={listRef}
      style={style}
      className="min-w-[240px] max-w-[360px] max-h-[240px] overflow-y-auto rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] backdrop-blur-[var(--glass-blur-value,20px)] shadow-lg p-1.5"
      role="listbox"
    >
      {files.length === 0 ? (
        <div className="px-3 py-2 text-xs text-muted-text">No files found</div>
      ) : (
        files.map((file, index) => {
          const relativePath = getRelativePath(file)
          const isAttachable = isChatAttachmentExtensionAllowed(file.name)
          return (
            <div
              key={file.id}
              role="option"
              aria-selected={index === focusedIndex}
              className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg cursor-pointer text-sm transition-colors ${
                index === focusedIndex
                  ? 'bg-[var(--color-overlay-bg)]'
                  : 'hover:bg-[var(--color-overlay-bg)]'
              } ${isAttachable ? '' : 'opacity-60'}`}
              onMouseDown={(e) => {
                e.preventDefault()
                onSelect(file)
              }}
            >
              <FileText className="w-4 h-4 shrink-0 text-muted-text" />
              <div className="min-w-0 flex-1">
                <div className="text-sm text-neutral-ink truncate">{file.name}</div>
                {relativePath && (
                  <div className="text-[11px] text-muted-text truncate">{relativePath}</div>
                )}
              </div>
            </div>
          )
        })
      )}
    </div>,
    document.body
  )
}

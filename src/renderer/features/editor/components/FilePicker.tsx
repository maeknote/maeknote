import { useState, useMemo, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { Search, File, X } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useWorkspaceStore } from '../../explorer/stores/workspaceStore'
import { useTabStore } from '../stores/tabStore'
import { getDisplayName } from '../utils/displayName'
import { toTabOpenPayload } from '../utils/readFileView'
import type { FileNode } from '../../../../shared/types'

interface FilePickerProps {
  onClose: () => void
}

export function FilePicker({ onClose }: FilePickerProps) {
  const [query, setQuery] = useState('')
  const [focusedIndex, setFocusedIndex] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const files = useWorkspaceStore((s) => s.files)
  const rootPath = useWorkspaceStore((s) => s.rootPath)

  // Auto-focus search input
  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  // Reset focused index when query changes
  useEffect(() => {
    setFocusedIndex(-1)
  }, [query])

  // Filter files (exclude directories)
  const filtered = useMemo(() => {
    const allFiles = files.filter((f) => !f.isDir)
    if (!query.trim()) return allFiles
    const q = query.toLowerCase()
    return allFiles.filter((f) => f.name.toLowerCase().includes(q))
  }, [files, query])

  // Get relative path for display
  const getRelativePath = useCallback(
    (file: FileNode): string => {
      if (!rootPath || !file.parent) return ''
      const relative = file.parent.startsWith(rootPath + '/')
        ? file.parent.slice(rootPath.length + 1)
        : file.parent === rootPath
          ? ''
          : file.parent
      return relative
    },
    [rootPath]
  )

  const handleSelect = useCallback(
    async (file: FileNode) => {
      const result = await window.api.readFile(file.id)
      if (result.success) {
        const parentName = file.parent ? file.parent.split('/').pop() ?? '' : ''
        const tabPayload = toTabOpenPayload(result)
        useTabStore
          .getState()
          .openTab(
            file.id,
            file.name,
            parentName,
            tabPayload.content,
            false,
            tabPayload.viewKind
          )
      }
      onClose()
    },
    [onClose]
  )

  // Keyboard navigation
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
        return
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setFocusedIndex((prev) => {
          const next = prev < filtered.length - 1 ? prev + 1 : prev
          return next
        })
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setFocusedIndex((prev) => {
          const next = prev > 0 ? prev - 1 : -1
          return next
        })
      } else if (e.key === 'Enter' && focusedIndex >= 0 && focusedIndex < filtered.length) {
        e.preventDefault()
        handleSelect(filtered[focusedIndex])
      }
    },
    [filtered, focusedIndex, handleSelect, onClose]
  )

  // Scroll focused item into view
  useEffect(() => {
    if (focusedIndex < 0 || !listRef.current) return
    const items = listRef.current.querySelectorAll('[data-file-item]')
    items[focusedIndex]?.scrollIntoView({ block: 'nearest' })
  }, [focusedIndex])

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[20vh] [&_*:focus-visible]:outline-none [&_*:focus]:outline-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/20 backdrop-blur-sm" />

      {/* Modal */}
      <div className="relative w-[480px] max-h-[400px] flex flex-col overflow-hidden glass-modal">
        {/* Header with search + close */}
        <div className="flex items-center gap-2 px-4 py-3 border-b border-[var(--glass-border)]">
          <Search className="w-4 h-4 text-muted-text shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search files..."
            className="flex-1 text-sm text-neutral-ink bg-transparent placeholder:text-muted-text"
            style={{ outline: 'none', boxShadow: 'none', border: 'none' }}
            spellCheck={false}
          />
          <button
            onClick={onClose}
            className="w-6 h-6 flex items-center justify-center rounded-full text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors shrink-0"
            aria-label="Close"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* File list */}
        <div ref={listRef} className="flex-1 overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-muted-text">
              {query ? 'No results found' : 'No files'}
            </div>
          ) : (
            filtered.map((file, index) => {
              const relativePath = getRelativePath(file)
              const isFocused = index === focusedIndex
              return (
                <button
                  key={file.id}
                  data-file-item
                  onClick={() => handleSelect(file)}
                  className={cn(
                    'w-full flex items-center gap-3 px-4 py-2 text-left transition-colors',
                    isFocused ? 'bg-surface-overlay-strong' : 'hover:bg-surface-overlay'
                  )}
                >
                  <File className="w-4 h-4 text-muted-text shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-neutral-ink truncate">
                      {getDisplayName(file.name)}
                    </div>
                    {relativePath && (
                      <div className="text-xs text-muted-text truncate">{relativePath}</div>
                    )}
                  </div>
                </button>
              )
            })
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}

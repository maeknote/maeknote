import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { FileText, Search } from 'lucide-react'
import { computePosition, offset, flip, shift } from '@floating-ui/dom'
import { useWorkspaceStore } from '../../../explorer/stores/workspaceStore'
import { useNotePickerStore } from '../../stores/notePickerStore'
import { useTabStore } from '../../stores/tabStore'
import { getDisplayName } from '../../utils/displayName'
import type { FileNode } from '@shared/types'

export function NotePicker(): React.ReactNode {
  const { isOpen, position, onSelect, close } = useNotePickerStore()
  const [query, setQuery] = useState('')
  const [focusedIndex, setFocusedIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [menuPos, setMenuPos] = useState({ x: 0, y: 0 })

  const files = useWorkspaceStore((s) => s.files)
  const rootPath = useWorkspaceStore((s) => s.rootPath)

  const getRelativePath = useCallback(
    (file: FileNode): string => {
      if (!rootPath || !file.parent) return ''
      if (file.parent === rootPath) return ''
      return file.parent.startsWith(rootPath + '/')
        ? file.parent.slice(rootPath.length + 1)
        : file.parent
    },
    [rootPath]
  )

  // Filter to .md files only, exclude current note
  const filtered = useMemo(() => {
    const activeTabId = useTabStore.getState().activeTabId
    const mdFiles = files.filter((f) => !f.isDir && f.name.endsWith('.md') && f.id !== activeTabId)
    if (!query.trim()) return mdFiles
    const q = query.toLowerCase()
    return mdFiles.filter((f) => {
      const relPath = getRelativePath(f)
      const searchTarget = relPath ? `${relPath}/${f.name}` : f.name
      return searchTarget.toLowerCase().includes(q)
    })
  }, [files, query, getRelativePath])

  // Reset state when opening
  useEffect(() => {
    if (!isOpen) return
    setQuery('')
    setFocusedIndex(0)
    const rafId = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(rafId)
  }, [isOpen])

  // Initialize menuPos from raw position, then refine with floating-ui
  useEffect(() => {
    if (!isOpen) return
    setMenuPos(position)

    if (!containerRef.current) return
    const virtualEl = {
      getBoundingClientRect: () => new DOMRect(position.x, position.y, 0, 0)
    }

    void computePosition(virtualEl, containerRef.current, {
      placement: 'bottom-start',
      middleware: [offset(4), flip({ padding: 16 }), shift({ padding: 16 })]
    }).then(({ x, y }) => {
      setMenuPos({ x, y })
    })
  }, [isOpen, position])

  // Click-outside to close
  useEffect(() => {
    if (!isOpen) return

    const handleClickOutside = (e: MouseEvent): void => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        close()
      }
    }

    // Delay to avoid the triggering click from immediately closing
    const timer = setTimeout(() => {
      document.addEventListener('mousedown', handleClickOutside)
    }, 0)

    return () => {
      clearTimeout(timer)
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isOpen, close])

  const handleSelect = useCallback(
    (file: FileNode) => {
      onSelect?.(file)
      close()
    },
    [onSelect, close]
  )

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
        return
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setFocusedIndex((prev) => (prev < filtered.length - 1 ? prev + 1 : prev))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setFocusedIndex((prev) => (prev > 0 ? prev - 1 : 0))
      } else if (e.key === 'Enter' && focusedIndex >= 0 && focusedIndex < filtered.length) {
        e.preventDefault()
        handleSelect(filtered[focusedIndex])
      }
    },
    [filtered, focusedIndex, handleSelect, close]
  )

  // Reset focused index when query changes
  useEffect(() => {
    setFocusedIndex(0)
  }, [query])

  // Scroll focused item into view
  useEffect(() => {
    if (focusedIndex < 0 || !listRef.current) return
    const items = listRef.current.querySelectorAll('[data-note-item]')
    items[focusedIndex]?.scrollIntoView({ block: 'nearest' })
  }, [focusedIndex])

  if (!isOpen) return null

  return createPortal(
    <div
      ref={containerRef}
      className="maek-note-picker"
      style={{
        position: 'fixed',
        left: `${menuPos.x}px`,
        top: `${menuPos.y}px`,
        zIndex: 1100
      }}
    >
      {/* Search input */}
      <div className="maek-note-picker-header">
        <Search className="maek-note-picker-search-icon" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Search notes..."
          className="maek-note-picker-input"
          spellCheck={false}
        />
      </div>

      {/* File list */}
      <div ref={listRef} className="maek-note-picker-list">
        {filtered.length === 0 ? (
          <div className="maek-note-picker-empty">
            {query ? 'No notes found' : 'No notes in workspace'}
          </div>
        ) : (
          filtered.map((file, index) => {
            const relativePath = getRelativePath(file)
            const isFocused = index === focusedIndex
            return (
              <button
                key={file.id}
                data-note-item
                onClick={() => handleSelect(file)}
                className={`maek-note-picker-item ${isFocused ? 'focused' : ''}`}
              >
                <FileText className="maek-note-picker-item-icon" />
                <div className="maek-note-picker-item-text">
                  <span className="maek-note-picker-item-name">{getDisplayName(file.name)}</span>
                  {relativePath && (
                    <span className="maek-note-picker-item-path">{relativePath}</span>
                  )}
                </div>
              </button>
            )
          })
        )}
      </div>
    </div>,
    document.body
  )
}

import React, { useState, useMemo, useEffect, useRef, useCallback, useDeferredValue } from 'react'
import { createPortal } from 'react-dom'
import { Search, Table } from 'lucide-react'
import { computePosition, offset, flip, shift } from '@floating-ui/dom'
import { useSearchableFiles, useWorkspaceStore } from '../../../explorer/stores/workspaceStore'
import { useNotePickerStore } from '../../stores/notePickerStore'
import { getDisplayName } from '../../utils/displayName'
import { getFileIcon } from '../../utils/fileIcons'
import {
  HighlightMatch,
  SEARCH_TUNING,
  getFileListSearchIndex,
  getNameMatchIndices,
  getPathMatchIndices,
  recencyScoreFor,
  scoreFiles,
  topRecentsFrom,
  useRecentFilesStore,
  type RankedResult
} from '../../../search'
import { getLinkTargets, orderEmptyState } from './linkTargets'
import type { FileNode } from '@shared/types'

/** Fixed row height so only the rows in view (plus overscan) are rendered. */
const ROW_HEIGHT = 44
const OVERSCAN = 4
const DEFAULT_VIEWPORT = ROW_HEIGHT * 7

/**
 * Link target picker for `[[`, the slash command, the bubble toolbar and the
 * link hover menu. Mounted once; the panel (and its index work) exists only
 * while the picker is open.
 */
export function NotePicker(): React.ReactNode {
  const isOpen = useNotePickerStore((s) => s.isOpen)
  if (!isOpen) return null
  return <NotePickerPanel />
}

function NotePickerPanel(): React.ReactNode {
  const { position, onSelect, close, sourcePath } = useNotePickerStore()
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const [focusedIndex, setFocusedIndex] = useState(0)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(DEFAULT_VIEWPORT)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [menuPos, setMenuPos] = useState(position)

  const files = useSearchableFiles()
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  // The tree is still being read: an empty list means "not yet", not "none".
  const indexing = useWorkspaceStore((s) => s.treeStatus === 'loading')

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

  // Cached per searchable-files array, so reopening reuses list and index.
  const linkTargets = useMemo(() => getLinkTargets(files), [files])
  const fuse = useMemo(() => getFileListSearchIndex(linkTargets, rootPath), [linkTargets, rootPath])

  const recentEntries = useRecentFilesStore((s) => s.entries)

  const results = useMemo((): RankedResult[] => {
    if (!deferredQuery.trim()) {
      const recentIds = topRecentsFrom(recentEntries, SEARCH_TUNING.emptyStateRecentsLimit).map(
        (r) => r.fileId
      )
      return orderEmptyState(linkTargets, recentIds, sourcePath).map((file) => ({
        file,
        score: 0,
        matches: []
      }))
    }
    return scoreFiles(fuse, deferredQuery, (fileId) =>
      recencyScoreFor(recentEntries[fileId])
    ).filter((result) => result.file.id !== sourcePath)
  }, [fuse, linkTargets, deferredQuery, recentEntries, sourcePath])

  useEffect(() => {
    const rafId = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(rafId)
  }, [])

  // Refine the raw position with floating-ui
  useEffect(() => {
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
  }, [position])

  // Click-outside to close
  useEffect(() => {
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
  }, [close])

  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const update = (): void => setViewportHeight(list.clientHeight || DEFAULT_VIEWPORT)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(list)
    return () => observer.disconnect()
  }, [])

  const handleSelect = useCallback(
    (file: FileNode) => {
      onSelect?.(file)
      close()
    },
    [onSelect, close]
  )

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      // Let the IME finish composing first. Selecting here moves focus to the
      // editor, and the IME would then commit the pending character there.
      if (e.nativeEvent.isComposing) return
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
        return
      }
      const last = results.length - 1
      const page = Math.max(1, Math.floor(viewportHeight / ROW_HEIGHT) - 1)
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setFocusedIndex((prev) => (prev < last ? prev + 1 : prev))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setFocusedIndex((prev) => (prev > 0 ? prev - 1 : 0))
      } else if (e.key === 'PageDown') {
        e.preventDefault()
        setFocusedIndex((prev) => Math.max(0, Math.min(last, prev + page)))
      } else if (e.key === 'PageUp') {
        e.preventDefault()
        setFocusedIndex((prev) => Math.max(0, prev - page))
      } else if (e.key === 'Enter' && focusedIndex >= 0 && focusedIndex < results.length) {
        e.preventDefault()
        handleSelect(results[focusedIndex].file)
      }
    },
    [results, focusedIndex, handleSelect, close, viewportHeight]
  )

  const handleQueryChange = useCallback((value: string): void => {
    setQuery(value)
    setFocusedIndex(0)
    if (listRef.current) listRef.current.scrollTop = 0
    setScrollTop(0)
  }, [])

  // Keep the focused row in view (rows outside the window are not in the DOM,
  // so compute the scroll position instead of calling scrollIntoView).
  useEffect(() => {
    const list = listRef.current
    if (focusedIndex < 0 || !list) return
    const top = focusedIndex * ROW_HEIGHT
    const bottom = top + ROW_HEIGHT
    if (top < list.scrollTop) list.scrollTop = top
    else if (bottom > list.scrollTop + list.clientHeight)
      list.scrollTop = bottom - list.clientHeight
  }, [focusedIndex])

  const firstIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN)
  const lastIndex = Math.min(
    results.length,
    Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN
  )
  const windowed = results.slice(firstIndex, lastIndex)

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
          onChange={(e) => handleQueryChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Search notes and files..."
          className="maek-note-picker-input"
          spellCheck={false}
        />
      </div>

      {/* File list */}
      <div
        ref={listRef}
        className="maek-note-picker-list"
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      >
        {results.length === 0 ? (
          <div className="maek-note-picker-empty">
            {indexing ? 'Indexing files…' : query ? 'No matching files' : 'No files in workspace'}
          </div>
        ) : (
          <div className="maek-note-picker-rows" style={{ height: results.length * ROW_HEIGHT }}>
            {windowed.map((result, offsetInWindow) => {
              const index = firstIndex + offsetInWindow
              const { file, matches } = result
              const relativePath = getRelativePath(file)
              const isFocused = index === focusedIndex
              const nameIndices = getNameMatchIndices(matches)
              const pathIndices = getPathMatchIndices(matches, relativePath)
              const fileIcon = file.isDatabase ? null : getFileIcon(file.name)
              const Icon = fileIcon ? fileIcon.icon : Table
              const displayName = file.isDatabase ? file.name : getDisplayName(file.name)
              return (
                <button
                  key={file.id}
                  data-note-item
                  onClick={() => handleSelect(file)}
                  className={`maek-note-picker-item ${isFocused ? 'focused' : ''}`}
                  style={{ top: index * ROW_HEIGHT, height: ROW_HEIGHT }}
                >
                  <Icon
                    className="maek-note-picker-item-icon"
                    style={fileIcon ? { color: fileIcon.color } : undefined}
                  />
                  <div className="maek-note-picker-item-text">
                    <span className="maek-note-picker-item-name">
                      <HighlightMatch text={displayName} indices={nameIndices} />
                    </span>
                    {relativePath && (
                      <span className="maek-note-picker-item-path">
                        <HighlightMatch text={relativePath} indices={pathIndices} />
                      </span>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}

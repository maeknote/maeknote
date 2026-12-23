import { manuallyReloadTab } from '../services/externalFileSync'
import { useLayout } from '@renderer/context'
import { useToast } from '@renderer/shared/components'
import {
  useState,
  useMemo,
  useEffect,
  useRef,
  useCallback,
  useDeferredValue,
  type ReactElement
} from 'react'
import { createPortal } from 'react-dom'
import { Search, File, Folder, Table, X } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useSearchableFiles, useWorkspaceStore } from '../../explorer/stores/workspaceStore'
import { revealInTree } from '../../explorer/utils/revealInTree'
import { getTreeIndex } from '../../explorer/utils/treeIndex'
import { useTabStore } from '../stores/tabStore'
import { getDisplayName } from '../utils/displayName'
import { resolveTabOpenPayload } from '../utils/openFileTab'
import { createDatabaseTabOpenPayload } from '../utils/readFileView'
import {
  HighlightMatch,
  SEARCH_TUNING,
  getNameMatchIndices,
  getPathMatchIndices,
  getWorkspaceSearchIndex,
  matchesAllWords,
  searchWords,
  recencyScoreFor,
  scoreFiles,
  topRecentsFrom,
  useRecentFilesStore,
  type RankedResult
} from '../../search'
import type { FileNode } from '../../../../shared/types'

interface FilePickerProps {
  targetPane?: { viewId: string; paneId: string }
  initialQuery?: string
  onClose: () => void
}

/** Fixed row height so only the rows in view (plus overscan) are rendered. */
const ROW_HEIGHT = 52
const OVERSCAN = 4
const LIST_ID = 'file-picker-results'
const optionId = (index: number): string => `${LIST_ID}-option-${index}`

export function FilePicker({
  onClose,
  initialQuery = '',
  targetPane
}: FilePickerProps): ReactElement {
  const openRequestRef = useRef(0)
  useEffect(
    () => () => {
      openRequestRef.current += 1
    },
    []
  )
  const { isLeftCollapsed, toggleLeft } = useLayout()
  const { showToast } = useToast()
  const [query, setQuery] = useState(initialQuery)
  const commandMode = query.startsWith('>')
  const activeTab = useTabStore((state) => state.tabs.find((tab) => tab.id === state.activeTabId))
  const canReload = !!activeTab && ['editor', 'preview', 'blocked'].includes(activeTab.viewKind)
  const commandVisible =
    commandMode && canReload && matchesAllWords('reload from disk', searchWords(query.slice(1)))
  const runReload = useCallback(() => {
    if (!activeTab) return
    onClose()
    void manuallyReloadTab(activeTab.id).catch((error) =>
      showToast(error instanceof Error ? error.message : 'Reload failed', 'error')
    )
  }, [activeTab, onClose, showToast])
  const deferredQuery = useDeferredValue(query)
  const [focusedIndex, setFocusedIndex] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(ROW_HEIGHT * 7)
  const files = useSearchableFiles()
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  // The tree is still being read: an empty list means "not yet", not "none".
  const indexing = useWorkspaceStore((s) => s.treeStatus === 'loading')
  const setFileOpenIntent = useWorkspaceStore((s) => s.setFileOpenIntent)
  const setSelectedFile = useWorkspaceStore((s) => s.setSelectedFile)
  const recentEntries = useRecentFilesStore((s) => s.entries)

  // Auto-focus search input
  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const handleQueryChange = useCallback((value: string): void => {
    setQuery(value)
    setFocusedIndex(-1)
    if (listRef.current) listRef.current.scrollTop = 0
    setScrollTop(0)
  }, [])

  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const update = (): void => setViewportHeight(list.clientHeight || ROW_HEIGHT * 7)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(list)
    return () => observer.disconnect()
  }, [])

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

  // Build Fuse index once per `files` change
  const fuse = useMemo(
    () => (commandMode ? null : getWorkspaceSearchIndex(files, rootPath)),
    [commandMode, files, rootPath]
  )

  // Rank results against the current query (deferred to keep input responsive)
  const results = useMemo((): RankedResult[] => {
    if (!fuse) return []
    if (!deferredQuery.trim()) {
      const topRecents = topRecentsFrom(recentEntries, SEARCH_TUNING.emptyStateRecentsLimit)
      const byId = getTreeIndex(files)
      const recentResults: RankedResult[] = []
      const seen = new Set<string>()
      for (const r of topRecents) {
        const file = byId.get(r.fileId)
        if (!file) continue
        recentResults.push({ file, score: 0, matches: [] })
        seen.add(file.id)
      }
      const remainder = files.filter((f) => !seen.has(f.id))
      return [...recentResults, ...remainder.map((file) => ({ file, score: 0, matches: [] as [] }))]
    }
    return scoreFiles(fuse, deferredQuery, (fileId) => recencyScoreFor(recentEntries[fileId]))
  }, [fuse, files, deferredQuery, recentEntries])

  const handleSelect = useCallback(
    async (file: FileNode) => {
      const request = ++openRequestRef.current
      const parentName = file.parent ? (file.parent.split('/').pop() ?? '') : ''

      if (file.isDatabase && !targetPane) {
        setFileOpenIntent({
          fileId: file.id,
          fileName: file.name,
          parentName,
          mode: 'preview',
          kind: 'database'
        })
        onClose()
        return
      }

      if (file.isDir && !file.isDatabase) {
        const error = revealInTree(file.id)
        if (error) {
          showToast(error, 'info')
          return
        }
        setSelectedFile(file)
        if (isLeftCollapsed) toggleLeft()
        onClose()
        return
      }

      const originViewId = useTabStore.getState().activeViewGroupId
      const workspace = useWorkspaceStore.getState().rootPath
      const tabPayload = file.isDatabase
        ? createDatabaseTabOpenPayload()
        : await resolveTabOpenPayload(file.id)
      if (request !== openRequestRef.current || workspace !== useWorkspaceStore.getState().rootPath)
        return
      if (
        targetPane &&
        !useTabStore
          .getState()
          .viewGroups.some(
            (view) =>
              view.id === targetPane.viewId &&
              view.panes.some((pane) => pane.id === targetPane.paneId)
          )
      )
        return
      if (!tabPayload) return

      const store = useTabStore.getState()
      if (targetPane)
        store.openPayloadInPane(
          targetPane.viewId,
          targetPane.paneId,
          file.id,
          file.name,
          parentName,
          tabPayload
        )
      else
        store.openTab(
          file.id,
          file.name,
          parentName,
          tabPayload,
          false,
          store.activeViewGroupId === originViewId
        )
      onClose()
    },
    [
      targetPane,
      onClose,
      setFileOpenIntent,
      setSelectedFile,
      isLeftCollapsed,
      toggleLeft,
      showToast
    ]
  )

  // Keyboard navigation
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
        return
      }

      if (commandMode) {
        if (e.key === 'Enter' && commandVisible) {
          e.preventDefault()
          runReload()
        }
        return
      }
      const last = results.length - 1
      const page = Math.max(1, Math.floor(viewportHeight / ROW_HEIGHT) - 1)
      if (e.key === 'ArrowDown' && e.metaKey) {
        e.preventDefault()
        setFocusedIndex(last)
      } else if (e.key === 'ArrowUp' && e.metaKey) {
        e.preventDefault()
        setFocusedIndex(results.length > 0 ? 0 : -1)
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        setFocusedIndex((prev) => (prev < last ? prev + 1 : prev))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setFocusedIndex((prev) => (prev > 0 ? prev - 1 : -1))
      } else if (e.key === 'PageDown') {
        e.preventDefault()
        setFocusedIndex((prev) => Math.min(last, Math.max(prev, 0) + page))
      } else if (e.key === 'PageUp') {
        e.preventDefault()
        setFocusedIndex((prev) => (prev <= 0 ? prev : Math.max(0, prev - page)))
      } else if (e.key === 'Enter' && focusedIndex >= 0 && focusedIndex < results.length) {
        e.preventDefault()
        handleSelect(results[focusedIndex].file)
      }
    },
    [
      results,
      focusedIndex,
      handleSelect,
      onClose,
      viewportHeight,
      commandMode,
      commandVisible,
      runReload
    ]
  )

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
            onChange={(e) => handleQueryChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search files or type > for commands..."
            role="combobox"
            aria-label={commandMode ? 'Search commands' : 'Search files'}
            aria-expanded={commandMode ? commandVisible : results.length > 0}
            aria-controls={LIST_ID}
            aria-autocomplete="list"
            aria-activedescendant={
              commandMode
                ? commandVisible
                  ? optionId(0)
                  : undefined
                : focusedIndex >= 0
                  ? optionId(focusedIndex)
                  : undefined
            }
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
        <div
          ref={listRef}
          className="flex-1 overflow-y-auto"
          onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
        >
          {commandMode ? (
            <div id={LIST_ID} role="listbox" aria-label="Commands">
              {commandVisible ? (
                <button
                  id={optionId(0)}
                  role="option"
                  aria-selected="true"
                  onClick={runReload}
                  className="w-full px-4 py-3 text-left text-sm text-neutral-ink bg-surface-overlay hover:bg-surface-overlay-strong"
                >
                  Reload from Disk
                </button>
              ) : (
                <div className="px-4 py-8 text-center text-sm text-muted-text">
                  No commands found
                </div>
              )}
            </div>
          ) : results.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-muted-text">
              {indexing ? 'Indexing files…' : query ? 'No results found' : 'No files'}
            </div>
          ) : (
            <div
              id={LIST_ID}
              role="listbox"
              aria-label="Files"
              className="relative"
              style={{ height: results.length * ROW_HEIGHT }}
            >
              {windowed.map((result, offset) => {
                const index = firstIndex + offset
                const { file, matches } = result
                const relativePath = getRelativePath(file)
                const isFocused = index === focusedIndex
                const displayName = file.isDir ? file.name : getDisplayName(file.name)
                const nameIndices = getNameMatchIndices(matches)
                const pathIndices = getPathMatchIndices(matches, relativePath)
                const Icon = file.isDatabase ? Table : file.isDir ? Folder : File
                return (
                  <div
                    key={file.id}
                    id={optionId(index)}
                    data-file-item
                    role="option"
                    aria-selected={isFocused}
                    aria-posinset={index + 1}
                    aria-setsize={results.length}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelect(file)}
                    style={{ position: 'absolute', top: index * ROW_HEIGHT, height: ROW_HEIGHT }}
                    className={cn(
                      'left-0 right-0 flex cursor-pointer items-center gap-3 px-4 text-left transition-colors',
                      isFocused ? 'bg-surface-overlay-strong' : 'hover:bg-surface-overlay'
                    )}
                  >
                    <Icon className="w-4 h-4 text-muted-text shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm text-neutral-ink truncate">
                        <HighlightMatch text={displayName} indices={nameIndices} />
                      </div>
                      {relativePath && (
                        <div className="text-xs text-muted-text truncate">
                          <HighlightMatch text={relativePath} indices={pathIndices} />
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}

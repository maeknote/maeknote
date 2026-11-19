import { paneSelections, usePaneViewKey } from '../context/PaneViewContext'
import { useEditor, EditorContent, type Editor as TiptapEditor } from '@tiptap/react'
import { useEffect, useCallback, useRef, useState, useMemo, type ReactElement } from 'react'
import { getEditorExtensions } from '../extensions'
import { TableOverlay } from './table'
import { BubbleToolbar } from './bubble-toolbar'
import { LinkHoverMenu } from './link-hover-menu'
import { NotePicker } from './note-picker'
import { HeadingRail } from './HeadingRail'
import { FindBar } from './find-bar/FindBar'
import { searchHighlightKey, type SearchMeta } from '../extensions/search-highlight'
import { cycleMatchIndex, matchStatusLabel } from './preview/pdfSearchModel'
import { useTabStore } from '../stores/tabStore'
import { useNotePickerStore } from '../stores/notePickerStore'
import type { EditorPaneProps } from '../types'
import type { Range } from '@tiptap/core'
import type { NoteImageImportSource } from '@shared/types'
import { useToast } from '@renderer/shared/components'
import {
  extractFileImportSources,
  getImportSourcesFromUriPayload,
  importAndInsertNoteImages,
  pickImageImportSources,
  readImageFilesAsImportSources
} from '../services/noteImageImport'
import { useHeadingCollapseSync } from '../hooks/useHeadingCollapseSync'
import { useMissingNoteLinks } from '../hooks/useMissingNoteLinks'
import { workspaceHref } from '@renderer/lib/pathUtils'
import { getDisplayName } from '../utils/displayName'
import {
  createLastDocumentSerializer,
  serializeMarkdownDocument
} from '../utils/lastDocumentSerializer'
import { assessEditableContent } from '../utils/frontmatter'
import { assessMarkdownContent, describeMarkdownAdmissionFailure } from '@shared/documentAdmission'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { openWorkspaceLink } from '../utils/openWorkspaceTarget'
import type { FileNode } from '@shared/types'
import '../styles/editor.css'
import { UnsupportedFileView } from './UnsupportedFileView'

interface DropImageSources {
  nativePathSources: NoteImageImportSource[]
  imageFiles: File[]
  uriSources: NoteImageImportSource[]
}

function extractDropImageSources(
  dataTransfer: DataTransfer,
  deduplicator: (sources: NoteImageImportSource[]) => NoteImageImportSource[]
): DropImageSources | null {
  const allFiles = Array.from(dataTransfer.files)
  const nativePathSources = extractFileImportSources(allFiles)
  const uriSources = deduplicator([
    ...getImportSourcesFromUriPayload(dataTransfer.getData('text/uri-list')),
    ...getImportSourcesFromUriPayload(dataTransfer.getData('text/plain'))
  ])
  const imageFiles =
    nativePathSources.length === 0
      ? allFiles.filter(
          (file) => file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(file.name)
        )
      : []

  if (nativePathSources.length === 0 && imageFiles.length === 0 && uriSources.length === 0) {
    return null
  }

  return { nativePathSources, imageFiles, uriSources }
}

export function EditorPane(props: EditorPaneProps): ReactElement {
  const issue = useMemo(() => assessMarkdownContent(props.initialContent), [props.initialContent])
  if (issue)
    return (
      <UnsupportedFileView
        message={describeMarkdownAdmissionFailure(issue)}
        filePath={props.tabId}
      />
    )
  return <EditorPaneContent {...props} />
}

function EditorPaneContent({
  tabId,
  initialContent,
  onUpdate,
  onSave,
  header,
  footer
}: EditorPaneProps): ReactElement {
  const viewKey = usePaneViewKey(tabId)
  const scrollRef = useRef<HTMLDivElement>(null)
  const scrollSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingScrollTopRef = useRef<number | null>(null)
  const dropHandledByPmRef = useRef(false)
  const SCROLL_SAVE_INTERVAL_MS = 120
  const { showToast } = useToast()
  const editorRef = useRef<TiptapEditor | null>(null)
  const onUpdateRef = useRef(onUpdate)
  const snapshotReader = useRef(createLastDocumentSerializer<ProseMirrorNode>())
  const readMarkdown = useCallback((current: TiptapEditor | null): string => {
    if (!current) return ''
    return snapshotReader.current(current.state.doc, () =>
      serializeMarkdownDocument(current, current.state.doc)
    )
  }, [])
  const assessSnapshot = useCallback(
    (markdown: string) => {
      const tab = useTabStore.getState().tabs.find((candidate) => candidate.id === tabId)
      return tab ? assessEditableContent(tab, markdown) : assessMarkdownContent(markdown)
    },
    [tabId]
  )
  const reportDocumentLimit = useCallback(() => {
    showToast(
      'This change exceeds the supported note size or complexity. Your existing note is unchanged.',
      'error'
    )
  }, [showToast])

  useEffect(() => {
    onUpdateRef.current = onUpdate
  }, [onUpdate])

  const formatImportErrors = useCallback((errors: string[]): string | null => {
    if (errors.length === 0) return null
    if (errors.length === 1) return errors[0]
    return `${errors[0]} (+${errors.length - 1} more)`
  }, [])

  const dedupeImportSources = useCallback(
    (sources: NoteImageImportSource[]): NoteImageImportSource[] => {
      const seen = new Set<string>()
      return sources.filter((source) => {
        const key =
          source.kind === 'file'
            ? `file:${source.filePath}`
            : `clipboard:${source.fileName}:${source.mimeType}:${source.dataBase64.length}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
    },
    []
  )

  const importSourcesAtTarget = useCallback(
    async ({
      editor,
      sources,
      range,
      insertPos
    }: {
      editor: TiptapEditor
      sources: NoteImageImportSource[]
      range?: Range
      insertPos?: number | null
    }) => {
      const result = await importAndInsertNoteImages({
        editor,
        notePath: tabId,
        sources,
        range,
        insertPos
      })

      const errorMessage = formatImportErrors(result.errors)
      if (errorMessage) {
        showToast(errorMessage, result.inserted > 0 ? 'info' : 'error')
      }
    },
    [formatImportErrors, showToast, tabId]
  )

  const handleSelectImage = useCallback(
    async ({ editor, range }: { editor: TiptapEditor; range: Range }) => {
      try {
        const sources = await pickImageImportSources(tabId)
        if (!sources || sources.length === 0) {
          editor.chain().focus().deleteRange(range).run()
          return
        }

        await importSourcesAtTarget({
          editor,
          sources,
          range
        })
      } catch (error) {
        editor.chain().focus().deleteRange(range).run()
        showToast(error instanceof Error ? error.message : 'Failed to import image', 'error')
      }
    },
    [importSourcesAtTarget, showToast, tabId]
  )

  const handleEditorPaste = useCallback(
    (view: { composing: boolean }, event: ClipboardEvent): boolean => {
      if (view.composing || !event.clipboardData) return false

      const activeEditor = editorRef.current
      if (!activeEditor || activeEditor.isDestroyed) return false

      const allFiles = Array.from(event.clipboardData.files)
      const nativePathSources = extractFileImportSources(allFiles)
      const uriSources = dedupeImportSources([
        ...getImportSourcesFromUriPayload(event.clipboardData.getData('text/uri-list')),
        ...getImportSourcesFromUriPayload(event.clipboardData.getData('text/plain'))
      ])
      const imageFiles =
        nativePathSources.length === 0
          ? allFiles.filter(
              (file) => file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(file.name)
            )
          : []

      let fallbackSources: NoteImageImportSource[] = []
      if (nativePathSources.length === 0 && imageFiles.length === 0 && uriSources.length === 0) {
        const result = window.api.editorReadClipboardSources()
        if (!result.success) {
          showToast(result.error, 'error')
          return false
        }

        fallbackSources = result.sources
        if (fallbackSources.length === 0) {
          return false
        }
      }

      event.preventDefault()

      void (async () => {
        try {
          const { sources: fileSources, errors } = await readImageFilesAsImportSources(imageFiles)
          const sources = dedupeImportSources([
            ...nativePathSources,
            ...fileSources,
            ...uriSources,
            ...fallbackSources
          ])
          const readErrorMessage = formatImportErrors(errors)
          if (readErrorMessage) {
            showToast(readErrorMessage, sources.length > 0 ? 'info' : 'error')
          }
          if (sources.length === 0) {
            return
          }

          await importSourcesAtTarget({
            editor: activeEditor,
            sources
          })
        } catch (error) {
          showToast(error instanceof Error ? error.message : 'Failed to import image', 'error')
        }
      })()

      return true
    },
    [dedupeImportSources, formatImportErrors, importSourcesAtTarget, showToast]
  )

  const runImageDropImport = useCallback(
    (activeEditor: TiptapEditor, dropSources: DropImageSources, insertPos: number | null) => {
      void (async () => {
        try {
          const { sources: fileSources, errors } = await readImageFilesAsImportSources(
            dropSources.imageFiles
          )
          const sources = dedupeImportSources([
            ...dropSources.nativePathSources,
            ...fileSources,
            ...dropSources.uriSources
          ])
          const readErrorMessage = formatImportErrors(errors)
          if (readErrorMessage) {
            showToast(readErrorMessage, sources.length > 0 ? 'info' : 'error')
          }
          if (sources.length === 0) {
            return
          }

          await importSourcesAtTarget({
            editor: activeEditor,
            sources,
            insertPos
          })
        } catch (error) {
          showToast(error instanceof Error ? error.message : 'Failed to import image', 'error')
        }
      })()
    },
    [dedupeImportSources, formatImportErrors, importSourcesAtTarget, showToast]
  )

  const handleEditorDrop = useCallback(
    (
      view: {
        composing: boolean
        posAtCoords: (coords: { left: number; top: number }) => { pos: number } | null
      },
      event: DragEvent
    ): boolean => {
      if (view.composing || !event.dataTransfer) return false

      const activeEditor = editorRef.current
      if (!activeEditor || activeEditor.isDestroyed) return false

      const dropSources = extractDropImageSources(event.dataTransfer, dedupeImportSources)
      if (!dropSources) return false

      event.preventDefault()
      dropHandledByPmRef.current = true
      void Promise.resolve().then(() => {
        dropHandledByPmRef.current = false
      })

      const insertPos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? null
      runImageDropImport(activeEditor, dropSources, insertPos)

      return true
    },
    [dedupeImportSources, runImageDropImport]
  )

  const handleLinkToNote = useCallback(
    ({ editor: ed, range }: { editor: TiptapEditor; range: Range }) => {
      ed.chain().focus().deleteRange(range).run()

      const coords = ed.view.coordsAtPos(ed.state.selection.from)
      useNotePickerStore.getState().open({ x: coords.left, y: coords.bottom }, (file: FileNode) => {
        const href = workspaceHref(tabId, file.id)
        const linkText = file.isDatabase ? file.name : getDisplayName(file.name)
        ed.chain()
          .focus()
          .insertContent({
            type: 'text',
            marks: [{ type: 'link', attrs: { href } }],
            text: linkText
          })
          // Continue typing as plain text, not inside the inclusive link mark.
          .unsetMark('link')
          .run()
      })
    },
    [tabId]
  )

  const editor = useEditor({
    extensions: getEditorExtensions({
      notePath: tabId,
      onDocumentRejected: reportDocumentLimit,
      readMarkdownSnapshot: snapshotReader.current,
      assessMarkdownSnapshot: assessSnapshot,
      onSelectImage: handleSelectImage,
      onLinkToNote: handleLinkToNote
    }),
    content: initialContent,
    editorProps: {
      attributes: {
        class: 'prose prose-neutral max-w-none focus:outline-none'
      },
      handlePaste: handleEditorPaste,
      handleDrop: handleEditorDrop,
      handleDOMEvents: {
        paste: (_view, event) => {
          const data = event.clipboardData
          if (!data) return false
          const raw = data.getData('text/html') || data.getData('text/plain')
          if (!assessMarkdownContent(raw)) return false
          event.preventDefault()
          reportDocumentLimit()
          return true
        },
        drop: (_view, event) => {
          const data = event.dataTransfer
          if (!data || data.files.length) return false
          const raw = data.getData('text/html') || data.getData('text/plain')
          if (!assessMarkdownContent(raw)) return false
          event.preventDefault()
          reportDocumentLimit()
          return true
        }
      },
      handleClick: (_view, _pos, event) => {
        const target = event.target as HTMLElement
        const anchor = target.closest('a.maek-link') as HTMLAnchorElement | null
        if (anchor && !anchor.classList.contains('maek-note-link')) {
          const externalHref = anchor.getAttribute('href')
          if (!externalHref) return false
          // External links open in the browser through the main process,
          // which only accepts http(s)/mailto/tel URLs.
          void window.api.openExternalUrl(externalHref)
          return true
        }

        const linkEl = target.closest('a.maek-note-link') as HTMLAnchorElement | null
        if (!linkEl) return false

        const href = linkEl.getAttribute('href')
        if (!href) return false

        void openWorkspaceLink(tabId, href, (message) => showToast(message, 'error'))

        return true // ProseMirror calls event.preventDefault()
      }
    },
    onCreate: ({ editor }) => {
      editorRef.current = editor
      const selection = paneSelections.get(viewKey)
      if (selection) {
        const end = editor.state.doc.content.size
        editor.commands.setTextSelection({
          from: Math.min(selection.from, end),
          to: Math.min(selection.to, end)
        })
      }
      // Capture Tiptap's normalized round-trip of the initial content as the dirty baseline.
      // Without this, lossless round-trip differences (bullet markers, heading style, etc.)
      // would mark the tab dirty before the user typed anything, blocking external file
      // sync auto-reload.
      const normalized = readMarkdown(editor)
      useTabStore.getState().rebaseSaved(tabId, normalized)
    },
    onSelectionUpdate: ({ editor }) => {
      const { from, to } = editor.state.selection
      paneSelections.set(viewKey, { from, to })
    },
    onDestroy: () => {
      editorRef.current = null
    },
    onUpdate: ({ editor }) => {
      if (onUpdateRef.current) {
        const markdown = readMarkdown(editor)
        onUpdateRef.current(markdown)
      }
    }
  })

  useHeadingCollapseSync(editor, tabId)
  useMissingNoteLinks(editor, tabId)

  // ── Find in note (Cmd/Ctrl+F) ──
  const [findOpen, setFindOpen] = useState(false)
  const [findQuery, setFindQuery] = useState('')
  const [findStatus, setFindStatus] = useState({ total: 0, current: -1 })
  const findInputRef = useRef<HTMLInputElement | null>(null)

  const dispatchSearch = useCallback(
    (meta: SearchMeta): void => {
      if (!editor || editor.isDestroyed) return
      editor.view.dispatch(editor.state.tr.setMeta(searchHighlightKey, meta))
    },
    [editor]
  )

  // Scroll the current match into view when it is outside the viewport.
  const revealCurrentMatch = useCallback((): void => {
    requestAnimationFrame(() => {
      const container = scrollRef.current
      const element = container?.querySelector<HTMLElement>('.maek-search-match-active')
      if (!container || !element) return
      const rect = element.getBoundingClientRect()
      const view = container.getBoundingClientRect()
      if (rect.top < view.top || rect.bottom > view.bottom) {
        element.scrollIntoView({ block: 'center' })
      }
    })
  }, [])

  // Mirror the plugin's match count and current index for the status label.
  useEffect(() => {
    if (!editor) return
    const sync = (): void => {
      const state = searchHighlightKey.getState(editor.state)
      const total = state?.matches.length ?? 0
      const current = state?.current ?? -1
      setFindStatus((previous) =>
        previous.total === total && previous.current === current ? previous : { total, current }
      )
    }
    editor.on('transaction', sync)
    return () => {
      editor.off('transaction', sync)
    }
  }, [editor])

  const handleFindQueryChange = useCallback(
    (value: string): void => {
      setFindQuery(value)
      // Start from the cursor, like browser find.
      dispatchSearch({ query: value, anchor: editor?.state.selection.from ?? 0 })
      revealCurrentMatch()
    },
    [dispatchSearch, editor, revealCurrentMatch]
  )

  const stepFind = useCallback(
    (direction: 1 | -1): void => {
      if (!editor) return
      const state = searchHighlightKey.getState(editor.state)
      if (!state || state.matches.length === 0) return
      dispatchSearch({ current: cycleMatchIndex(state.current, state.matches.length, direction) })
      revealCurrentMatch()
    },
    [dispatchSearch, editor, revealCurrentMatch]
  )

  const openFind = useCallback((): void => {
    // Seed the query with a short single-line selection, like browser find.
    if (editor && !editor.state.selection.empty) {
      const { from, to } = editor.state.selection
      const selected = editor.state.doc.textBetween(from, to, '\n')
      if (selected && selected.length <= 200 && !selected.includes('\n')) {
        setFindQuery(selected)
        dispatchSearch({ query: selected, anchor: from })
      }
    }
    setFindOpen(true)
    requestAnimationFrame(() => findInputRef.current?.select())
  }, [dispatchSearch, editor])

  // Closing selects the current match in the note and returns focus to it.
  const closeFind = useCallback((): void => {
    setFindOpen(false)
    setFindQuery('')
    if (!editor || editor.isDestroyed) return
    const state = searchHighlightKey.getState(editor.state)
    const match = state && state.current >= 0 ? state.matches[state.current] : null
    dispatchSearch({ query: '' })
    if (match) {
      editor.chain().focus().setTextSelection(match).run()
    } else {
      editor.commands.focus()
    }
  }, [dispatchSearch, editor])

  // Cmd/Ctrl+F opens find whenever this note is the focused pane's tab.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
      if (event.key.toLowerCase() !== 'f') return
      if (useTabStore.getState().activeTabId !== tabId) return
      event.preventDefault()
      openFind()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [openFind, tabId])

  // Handle Cmd+S save
  const handleSave = useCallback(() => {
    if (editor && onSave) {
      const markdown = readMarkdown(editor)
      onSave(markdown)
    }
  }, [editor, onSave, readMarkdown])

  useEffect(() => {
    editorRef.current = editor
    return () => {
      if (editorRef.current === editor) {
        editorRef.current = null
      }
    }
  }, [editor])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault()
        handleSave()
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'x') {
        if (!editor || !editor.isFocused) return
        e.preventDefault()
        editor.chain().focus().toggleStrike().run()
        return
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v') {
        if (!editor || !editor.isFocused) return
        return
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [handleSave, editor])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return

    // Inputs in the header (properties) keep the browser's own drop behavior.
    const isInHeader = (e: DragEvent): boolean =>
      e.target instanceof Element && e.target.closest('[data-note-header]') !== null

    const handleContainerDragOver = (e: DragEvent): void => {
      if (isInHeader(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    }

    const handleContainerDrop = (e: DragEvent): void => {
      if (isInHeader(e)) return
      // ProseMirror already handled the drop via handleEditorDrop
      if (dropHandledByPmRef.current) return

      const activeEditor = editorRef.current
      if (!activeEditor || activeEditor.isDestroyed || !e.dataTransfer) {
        e.preventDefault()
        return
      }

      const dropSources = extractDropImageSources(e.dataTransfer, dedupeImportSources)
      if (!dropSources) {
        e.preventDefault()
        return
      }

      e.preventDefault()

      // Try posAtCoords for drop position, fallback to end of document
      const insertPos =
        activeEditor.view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos ?? null

      runImageDropImport(activeEditor, dropSources, insertPos)
    }

    el.addEventListener('dragover', handleContainerDragOver as EventListener)
    el.addEventListener('drop', handleContainerDrop as EventListener)
    return () => {
      el.removeEventListener('dragover', handleContainerDragOver as EventListener)
      el.removeEventListener('drop', handleContainerDrop as EventListener)
    }
  }, [dedupeImportSources, runImageDropImport])

  // Save scroll position on scroll (throttled)
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return

    const flushPendingScrollPosition = (): void => {
      if (pendingScrollTopRef.current === null) return
      useTabStore.getState().updateScrollPosition(viewKey, pendingScrollTopRef.current)
      pendingScrollTopRef.current = null
    }

    const handleScroll = (): void => {
      pendingScrollTopRef.current = el.scrollTop
      if (scrollSaveTimerRef.current !== null) return

      scrollSaveTimerRef.current = setTimeout(() => {
        scrollSaveTimerRef.current = null
        flushPendingScrollPosition()
      }, SCROLL_SAVE_INTERVAL_MS)
    }

    el.addEventListener('scroll', handleScroll, { passive: true })
    return () => {
      el.removeEventListener('scroll', handleScroll)
      if (scrollSaveTimerRef.current !== null) {
        clearTimeout(scrollSaveTimerRef.current)
        scrollSaveTimerRef.current = null
      }
      flushPendingScrollPosition()
    }
  }, [tabId, viewKey])

  // Restore scroll position on mount
  useEffect(() => {
    const savedScrollTop = useTabStore.getState().scrollPositionsByTabId[viewKey]
    if (editor && savedScrollTop != null && scrollRef.current) {
      requestAnimationFrame(() => {
        scrollRef.current?.scrollTo(0, savedScrollTop)
      })
    }
  }, [editor, tabId, viewKey])

  // Update content when initialContent changes (e.g., external file sync reload)
  useEffect(() => {
    if (editor && !editor.isDestroyed) {
      const currentContent = readMarkdown(editor)
      if (currentContent !== initialContent) {
        const issue = assessMarkdownContent(initialContent)
        if (issue) throw new Error(describeMarkdownAdmissionFailure(issue))
        const scroll = scrollRef.current
        const scrollTop = scroll?.scrollTop ?? 0
        const scrollLeft = scroll?.scrollLeft ?? 0
        const { from, to } = editor.state.selection
        editor.commands.setContent(initialContent, { emitUpdate: false })
        const end = editor.state.doc.content.size
        editor.commands.setTextSelection({ from: Math.min(from, end), to: Math.min(to, end) })
        if (scroll) {
          scroll.scrollTop = scrollTop
          scroll.scrollLeft = scrollLeft
        }
        requestAnimationFrame(() => {
          if (scroll?.isConnected) {
            scroll.scrollTop = scrollTop
            scroll.scrollLeft = scrollLeft
          }
        })
        // Re-align baseline to the post-setContent normalized output so the tab is clean
        // and matches Tiptap's actual document state.
        const reNormalized = readMarkdown(editor)
        useTabStore.getState().rebaseSaved(tabId, reNormalized)
      }
    }
  }, [editor, initialContent, tabId, readMarkdown])

  if (!editor) {
    return (
      <div className="flex items-center justify-center h-full text-muted-text">
        Loading editor...
      </div>
    )
  }

  return (
    <div className="maek-editor-pane">
      <div ref={scrollRef} className="maek-editor-scroll">
        {header || footer ? (
          // The body grows to fill the pane, so clicking below short notes
          // still focuses the editor; header and footer scroll with the content.
          <div className="flex min-h-full flex-col">
            {header && <div data-note-header>{header}</div>}
            <EditorContent editor={editor} className="maek-editor-body" />
            {footer}
          </div>
        ) : (
          <EditorContent editor={editor} className="h-full" />
        )}
        <BubbleToolbar editor={editor} notePath={tabId} />
        <LinkHoverMenu editor={editor} notePath={tabId} />
        <TableOverlay editor={editor} />
        <NotePicker />
      </div>
      <HeadingRail editor={editor} scrollContainerRef={scrollRef} />
      {findOpen && (
        <FindBar
          inputRef={findInputRef}
          query={findQuery}
          onQueryChange={handleFindQueryChange}
          statusLabel={matchStatusLabel(findStatus.current, findStatus.total)}
          canStep={findStatus.total > 0}
          onStep={stepFind}
          onClose={closeFind}
          placeholder="Find in note"
        />
      )}
    </div>
  )
}

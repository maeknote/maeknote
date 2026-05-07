import { useEditor, EditorContent, type Editor as TiptapEditor } from '@tiptap/react'
import { useEffect, useCallback, useRef, type ReactElement } from 'react'
import { getEditorExtensions } from '../extensions'
import { TableOverlay } from './table'
import { BubbleToolbar } from './bubble-toolbar'
import { getEditorSelectionContext } from '../utils/editorSelection'
import { LinkHoverMenu } from './link-hover-menu'
import { NotePicker } from './note-picker'
import { HeadingRail } from './HeadingRail'
import { useTabStore } from '../stores/tabStore'
import { useNotePickerStore } from '../stores/notePickerStore'
import { useEditorRuntimeStore } from '../stores/editorRuntimeStore'
import { useFileContextStore } from '../../chat/stores/fileContextStore'
import { useLayout } from '@renderer/context'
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
import { resolvePath, dirname, relativePath } from '@renderer/lib/pathUtils'
import { resolveTabOpenPayload } from '../utils/openFileTab'
import { getDisplayName } from '../utils/displayName'
import type { FileNode } from '@shared/types'
import '../styles/editor.css'

// Helper to get markdown from editor (tiptap-markdown storage)
function getMarkdownFromEditor(editor: TiptapEditor | null): string {
  if (!editor) return ''
  // tiptap-markdown stores getMarkdown in storage.markdown
  const storage = editor.storage as { markdown?: { getMarkdown: () => string } }
  return storage.markdown?.getMarkdown?.() ?? ''
}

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

export function EditorPane({
  tabId,
  initialContent,
  onUpdate,
  onSave
}: EditorPaneProps): ReactElement {
  const scrollRef = useRef<HTMLDivElement>(null)
  const scrollSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingScrollTopRef = useRef<number | null>(null)
  const dropHandledByPmRef = useRef(false)
  const SCROLL_SAVE_INTERVAL_MS = 120
  const { openRight } = useLayout()
  const { showToast } = useToast()
  const openRightRef = useRef(openRight)
  const editorRef = useRef<TiptapEditor | null>(null)
  const onUpdateRef = useRef(onUpdate)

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
        const href = relativePath(tabId, file.id)
        const linkText = getDisplayName(file.name)
        ed.chain()
          .focus()
          .insertContent({
            type: 'text',
            marks: [{ type: 'link', attrs: { href } }],
            text: linkText
          })
          .run()
      })
    },
    [tabId]
  )

  const editor = useEditor({
    extensions: getEditorExtensions({
      notePath: tabId,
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
      handleClick: (_view, _pos, event) => {
        const target = event.target as HTMLElement
        const linkEl = target.closest('a.maek-note-link') as HTMLAnchorElement | null
        if (!linkEl) return false

        const href = linkEl.getAttribute('href')
        if (!href) return false

        const absPath = resolvePath(dirname(tabId), href)

        void (async () => {
          const tabPayload = await resolveTabOpenPayload(absPath)
          if (!tabPayload) return

          const fileName = absPath.split('/').pop() ?? ''
          const parentDir = absPath.split('/').slice(0, -1).pop() ?? ''
          useTabStore.getState().openTab(absPath, fileName, parentDir, tabPayload, false)
        })()

        return true // ProseMirror calls event.preventDefault()
      }
    },
    onCreate: ({ editor }) => {
      editorRef.current = editor
      // Capture Tiptap's normalized round-trip of the initial content as the dirty baseline.
      // Without this, lossless round-trip differences (bullet markers, heading style, etc.)
      // would mark the tab dirty before the user typed anything, blocking external file
      // sync auto-reload.
      const normalized = getMarkdownFromEditor(editor)
      useTabStore.getState().rebaseSaved(tabId, normalized)
    },
    onDestroy: () => {
      editorRef.current = null
    },
    onUpdate: ({ editor }) => {
      if (onUpdateRef.current) {
        const markdown = getMarkdownFromEditor(editor)
        onUpdateRef.current(markdown)
      }
    }
  })

  useHeadingCollapseSync(editor, tabId)

  // Handle Cmd+S save
  const handleSave = useCallback(() => {
    if (editor && onSave) {
      const markdown = getMarkdownFromEditor(editor)
      onSave(markdown)
    }
  }, [editor, onSave])

  useEffect(() => {
    editorRef.current = editor
    return () => {
      if (editorRef.current === editor) {
        editorRef.current = null
      }
    }
  }, [editor])

  useEffect(() => {
    openRightRef.current = openRight
  }, [openRight])

  useEffect(() => {
    if (!editor || editor.isDestroyed) return

    const insertText = (text: string): boolean => {
      if (editor.isDestroyed) return false
      editor.commands.focus()
      const { state, view } = editor
      const transaction = state.tr.insertText(text, state.selection.from, state.selection.to)
      view.dispatch(transaction)
      return true
    }

    useEditorRuntimeStore.getState().registerEditor(tabId, insertText)

    return () => {
      useEditorRuntimeStore.getState().clearEditor(tabId)
    }
  }, [editor, tabId])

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
      if ((e.metaKey || e.ctrlKey) && e.key === 'l') {
        e.preventDefault()
        if (!editor || !editor.isFocused || editor.state.selection.empty) return

        const context = getEditorSelectionContext(editor)
        if (!context) return

        const activeTabId = useTabStore.getState().activeTabId
        const activeTab = useTabStore.getState().tabs.find((t) => t.id === activeTabId)
        if (!activeTab) return

        useFileContextStore
          .getState()
          .addSnippetAttachment(
            activeTab.id,
            activeTab.name,
            context.text,
            context.startLine,
            context.endLine
          )

        openRightRef.current()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [handleSave, editor])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return

    const handleContainerDragOver = (e: DragEvent): void => {
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    }

    const handleContainerDrop = (e: DragEvent): void => {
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
      useTabStore.getState().updateScrollPosition(tabId, pendingScrollTopRef.current)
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
  }, [tabId])

  // Restore scroll position on mount
  useEffect(() => {
    const savedScrollTop = useTabStore.getState().scrollPositionsByTabId[tabId]
    if (editor && savedScrollTop != null && scrollRef.current) {
      requestAnimationFrame(() => {
        scrollRef.current?.scrollTo(0, savedScrollTop)
      })
    }
  }, [editor, tabId])

  // Update content when initialContent changes (e.g., external file sync reload)
  useEffect(() => {
    if (editor && !editor.isDestroyed) {
      const currentContent = getMarkdownFromEditor(editor)
      if (currentContent !== initialContent) {
        editor.commands.setContent(initialContent, { emitUpdate: false })
        // Re-align baseline to the post-setContent normalized output so the tab is clean
        // and matches Tiptap's actual document state.
        const reNormalized = getMarkdownFromEditor(editor)
        useTabStore.getState().rebaseSaved(tabId, reNormalized)
      }
    }
  }, [editor, initialContent, tabId])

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
        <EditorContent editor={editor} className="h-full" />
        <BubbleToolbar editor={editor} notePath={tabId} />
        <LinkHoverMenu editor={editor} notePath={tabId} />
        <TableOverlay editor={editor} />
        <NotePicker />
      </div>
      <HeadingRail editor={editor} scrollContainerRef={scrollRef} />
    </div>
  )
}

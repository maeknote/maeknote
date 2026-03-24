import { useEditor, EditorContent, type Editor as TiptapEditor } from '@tiptap/react'
import type { Range } from '@tiptap/core'
import { useEffect, useCallback, useRef } from 'react'
import { getEditorExtensions } from '../extensions'
import { TableOverlay } from './table'
import { BubbleToolbar } from './bubble-toolbar'
import { getEditorSelectionContext } from '../utils/editorSelection'
import { LinkHoverMenu } from './link-hover-menu'
import { useTabStore } from '../stores/tabStore'
import { useEditorRuntimeStore } from '../stores/editorRuntimeStore'
import { useFileContextStore } from '../../chat/stores/fileContextStore'
import { useLayout } from '@renderer/context'
import { useToast } from '@renderer/shared/components'
import type { EditorPaneProps } from '../types'
import {
  filesToImportSources,
  importAndInsertNoteImages,
  isSupportedImageFile,
  pickImageImportSources
} from '../services/noteImageImport'
import '../styles/editor.css'

// Helper to get markdown from editor (tiptap-markdown storage)
function getMarkdownFromEditor(editor: TiptapEditor | null): string {
  if (!editor) return ''
  // tiptap-markdown stores getMarkdown in storage.markdown
  const storage = editor.storage as { markdown?: { getMarkdown: () => string } }
  return storage.markdown?.getMarkdown?.() ?? ''
}

function collectClipboardImageFiles(event: ClipboardEvent): File[] {
  return Array.from(event.clipboardData?.items ?? [])
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null && isSupportedImageFile(file))
}

function collectDroppedImageFiles(event: DragEvent): File[] {
  return Array.from(event.dataTransfer?.files ?? []).filter((file) => isSupportedImageFile(file))
}

export function EditorPane({ tabId, initialContent, onUpdate, onSave }: EditorPaneProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const scrollSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingScrollTopRef = useRef<number | null>(null)
  const SCROLL_SAVE_INTERVAL_MS = 120
  const { openRight } = useLayout()
  const { showToast } = useToast()
  const openRightRef = useRef(openRight)
  const editorRef = useRef<TiptapEditor | null>(null)

  const showImportError = useCallback(
    (message: string) => {
      showToast(message, 'error')
    },
    [showToast]
  )

  const importImageSources = useCallback(
    async ({
      sources,
      range,
      insertPos
    }: {
      sources: Awaited<ReturnType<typeof filesToImportSources>>
      range?: Range
      insertPos?: number | null
    }) => {
      const editorInstance = editorRef.current
      if (!editorInstance || editorInstance.isDestroyed || sources.length === 0) return false

      try {
        const { inserted, errors } = await importAndInsertNoteImages({
          editor: editorInstance,
          notePath: tabId,
          sources,
          range,
          insertPos
        })

        if (errors.length > 0) {
          showImportError(errors[0])
        }

        return inserted > 0
      } catch (error) {
        showImportError(error instanceof Error ? error.message : 'Failed to import images')
        return false
      }
    },
    [showImportError, tabId]
  )

  const importImageFiles = useCallback(
    async ({
      files,
      range,
      insertPos
    }: {
      files: File[]
      range?: Range
      insertPos?: number | null
    }) => {
      const sources = await filesToImportSources(files)
      return importImageSources({ sources, range, insertPos })
    },
    [importImageSources]
  )

  const pickAndImportImages = useCallback(
    async (range?: Range) => {
      try {
        const sources = await pickImageImportSources(tabId)
        if (!sources || sources.length === 0) return false
        return importImageSources({ sources, range })
      } catch (error) {
        showImportError(error instanceof Error ? error.message : 'Failed to import images')
        return false
      }
    },
    [importImageSources, showImportError, tabId]
  )

  const editor = useEditor({
    extensions: getEditorExtensions({
      notePath: tabId,
      onSelectImage: async ({ range }) => {
        await pickAndImportImages(range)
      }
    }),
    content: initialContent,
    editorProps: {
      attributes: {
        class: 'prose prose-neutral max-w-none focus:outline-none'
      },
      handlePaste: (_view, event) => {
        const files = collectClipboardImageFiles(event)
        if (files.length === 0) return false

        void importImageFiles({ files })
        return true
      },
      handleDrop: (view, event) => {
        const files = collectDroppedImageFiles(event)
        if (files.length === 0) return false

        const insertPos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? null
        void importImageFiles({ files, insertPos })
        return true
      }
    },
    onCreate: ({ editor }) => {
      editorRef.current = editor
    },
    onDestroy: () => {
      editorRef.current = null
    },
    onUpdate: ({ editor }) => {
      if (onUpdate) {
        const markdown = getMarkdownFromEditor(editor)
        onUpdate(markdown)
      }
    }
  })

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
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault()
        handleSave()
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

  // Save scroll position on scroll (throttled)
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return

    const flushPendingScrollPosition = (): void => {
      if (pendingScrollTopRef.current === null) return
      useTabStore.getState().updateScrollPosition(tabId, pendingScrollTopRef.current)
      pendingScrollTopRef.current = null
    }

    const handleScroll = () => {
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

  // Update content when initialContent changes
  useEffect(() => {
    if (editor && !editor.isDestroyed) {
      const currentContent = getMarkdownFromEditor(editor)
      if (currentContent !== initialContent) {
        editor.commands.setContent(initialContent, { emitUpdate: false })
      }
    }
  }, [editor, initialContent])

  if (!editor) {
    return (
      <div className="flex items-center justify-center h-full text-muted-text">
        Loading editor...
      </div>
    )
  }

  return (
    <div ref={scrollRef} className="h-full overflow-y-auto">
      <EditorContent editor={editor} className="h-full" />
      <BubbleToolbar editor={editor} />
      <LinkHoverMenu editor={editor} />
      <TableOverlay editor={editor} />
    </div>
  )
}

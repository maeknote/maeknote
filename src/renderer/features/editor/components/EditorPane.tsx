import { useEditor, EditorContent } from '@tiptap/react'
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
import type { EditorPaneProps } from '../types'
import '../styles/editor.css'

// Helper to get markdown from editor (tiptap-markdown storage)
function getMarkdownFromEditor(editor: ReturnType<typeof useEditor>): string {
  if (!editor) return ''
  // tiptap-markdown stores getMarkdown in storage.markdown
  const storage = editor.storage as { markdown?: { getMarkdown: () => string } }
  return storage.markdown?.getMarkdown?.() ?? ''
}

export function EditorPane({ tabId, initialContent, onUpdate, onSave }: EditorPaneProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const scrollSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingScrollTopRef = useRef<number | null>(null)
  const SCROLL_SAVE_INTERVAL_MS = 120
  const { openRight } = useLayout()
  const openRightRef = useRef(openRight)
  const editor = useEditor({
    extensions: getEditorExtensions(),
    content: initialContent,
    editorProps: {
      attributes: {
        class: 'prose prose-neutral max-w-none focus:outline-none'
      }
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

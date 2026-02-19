import { useEditor, EditorContent } from '@tiptap/react'
import { useEffect, useCallback } from 'react'
import { getEditorExtensions } from '../extensions'
import { TableOverlay } from './table'
import { BubbleToolbar } from './bubble-toolbar'
import { getEditorSelectionContext } from '../utils/editorSelection'
import { LinkHoverMenu } from './link-hover-menu'
import { useTabStore } from '../stores/tabStore'
import { useFileContextStore } from '../../chat/stores/fileContextStore'
import type { EditorPaneProps } from '../types'
import '../styles/editor.css'

// Helper to get markdown from editor (tiptap-markdown storage)
function getMarkdownFromEditor(editor: ReturnType<typeof useEditor>): string {
  if (!editor) return ''
  // tiptap-markdown stores getMarkdown in storage.markdown
  const storage = editor.storage as { markdown?: { getMarkdown: () => string } }
  return storage.markdown?.getMarkdown?.() ?? ''
}

export function EditorPane({ initialContent, onUpdate, onSave }: EditorPaneProps) {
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
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [handleSave, editor])

  // Update content when initialContent changes
  useEffect(() => {
    if (editor && initialContent && !editor.isDestroyed) {
      const currentContent = getMarkdownFromEditor(editor)
      if (currentContent !== initialContent) {
        editor.commands.setContent(initialContent)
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
    <div className="h-full overflow-y-auto">
      <EditorContent editor={editor} className="h-full" />
      <BubbleToolbar editor={editor} />
      <LinkHoverMenu editor={editor} />
      <TableOverlay editor={editor} />
    </div>
  )
}

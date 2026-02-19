import type { Editor } from '@tiptap/react'

export function getEditorSelectionContext(editor: Editor): {
  text: string
  startLine: number
  endLine: number
} | null {
  const { from, to, empty } = editor.state.selection
  if (empty) return null

  const text = editor.state.doc.textBetween(from, to, '\n')
  if (!text.trim()) return null

  // Calculate line numbers
  const textBeforeFrom = editor.state.doc.textBetween(0, from, '\n')
  const startLine = (textBeforeFrom.match(/\n/g) || []).length + 1
  const endLine = startLine + (text.match(/\n/g) || []).length

  return { text, startLine, endLine }
}

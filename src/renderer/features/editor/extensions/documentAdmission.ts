import { Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import type { Node } from '@tiptap/pm/model'
import {
  assessMarkdownContent,
  MARKDOWN_LIMITS,
  type MarkdownAdmissionFailure
} from '@shared/documentAdmission'
import {
  serializeMarkdownDocument,
  type DocumentSnapshotReader
} from '../utils/lastDocumentSerializer'

export function assessEditorDocument(document: Node): MarkdownAdmissionFailure | null {
  let nodes = 0
  let characters = 0
  let codeCharacters = 0
  let cells = 0
  let issue: MarkdownAdmissionFailure | null = null
  document.descendants((node) => {
    if (issue) return false
    if (++nodes > MARKDOWN_LIMITS.documentNodes)
      issue = { code: 'document-nodes', limit: MARKDOWN_LIMITS.documentNodes }
    if (node.isText) characters += new TextEncoder().encode(node.text ?? '').byteLength
    if (characters > MARKDOWN_LIMITS.bytes) issue = { code: 'bytes', limit: MARKDOWN_LIMITS.bytes }
    if (node.type.name === 'codeBlock') codeCharacters += node.textContent.length
    if (codeCharacters > MARKDOWN_LIMITS.codeCharacters)
      issue = { code: 'code', limit: MARKDOWN_LIMITS.codeCharacters }
    if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') cells++
    if (cells > MARKDOWN_LIMITS.tableCells)
      issue = { code: 'table-cells', limit: MARKDOWN_LIMITS.tableCells }
    return !issue
  })
  return issue
}

export const DocumentAdmission = Extension.create<{
  onRejected?: (issue: MarkdownAdmissionFailure) => void
  readSnapshot?: DocumentSnapshotReader<Node>
  assessSnapshot?: (markdown: string) => MarkdownAdmissionFailure | null
}>({
  name: 'documentAdmission',
  addOptions() {
    return {}
  },
  addProseMirrorPlugins() {
    const onRejected = this.options.onRejected
    const readSnapshot = this.options.readSnapshot ?? ((_document, serialize) => serialize())
    const assessSnapshot = this.options.assessSnapshot ?? assessMarkdownContent
    const editor = this.editor
    return [
      new Plugin({
        filterTransaction(transaction) {
          if (!transaction.docChanged) return true
          const issue =
            assessEditorDocument(transaction.doc) ??
            assessSnapshot(
              readSnapshot(transaction.doc, () =>
                serializeMarkdownDocument(editor, transaction.doc)
              )
            )
          if (!issue) return true
          onRejected?.(issue)
          return false
        }
      })
    ]
  }
})

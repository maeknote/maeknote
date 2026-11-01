/** One snapshot per view; older undo documents never retain full Markdown copies. */
import type { Editor } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'

export type DocumentSnapshotReader<Document extends object> = (
  document: Document,
  serialize: () => string
) => string

/** The installed Markdown serializer can serialize a candidate doc before it is committed. */
export function serializeMarkdownDocument(editor: Editor, document: Node): string {
  const storage: unknown = Reflect.get(editor.storage, 'markdown')
  if (typeof storage !== 'object' || storage === null || !('serializer' in storage))
    throw new Error('Markdown serializer is unavailable')
  const serializer = storage.serializer
  if (
    typeof serializer !== 'object' ||
    serializer === null ||
    !('serialize' in serializer) ||
    typeof serializer.serialize !== 'function'
  )
    throw new Error('Markdown serializer is unavailable')
  const markdown: unknown = serializer.serialize(document)
  if (typeof markdown !== 'string') throw new Error('Markdown serializer returned invalid content')
  return markdown
}

export function createLastDocumentSerializer<Document extends object>() {
  let previous: { document: Document; markdown: string } | null = null
  return (document: Document, serialize: () => string): string => {
    if (previous?.document === document) return previous.markdown
    const markdown = serialize()
    previous = { document, markdown }
    return markdown
  }
}

import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import { Markdown } from 'tiptap-markdown'
import { TableRow } from '@tiptap/extension-table-row'
import { TableHeader } from '@tiptap/extension-table-header'
import { TableCell } from '@tiptap/extension-table-cell'
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight'
import { common, createLowlight } from 'lowlight'
import { MaekTable } from './table'

const lowlight = createLowlight(common)

export function getEditorExtensions() {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      codeBlock: false, // Use CodeBlockLowlight instead
    }),
    Placeholder.configure({
      placeholder: 'Start writing...',
    }),
    Markdown.configure({
      html: false,
      transformPastedText: true,
    }),
    // Table extensions (MAEK custom table with no manual resize)
    MaekTable,
    TableRow,
    TableHeader,
    TableCell,
    // Code block with syntax highlighting
    CodeBlockLowlight.configure({
      lowlight,
      defaultLanguage: 'plaintext',
      HTMLAttributes: { class: 'tiptap-code-block' },
    }),
  ]
}

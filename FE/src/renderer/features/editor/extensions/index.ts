import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import { Markdown } from 'tiptap-markdown'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { TableRow } from '@tiptap/extension-table-row'
import { TableHeader } from '@tiptap/extension-table-header'
import { TableCell } from '@tiptap/extension-table-cell'
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight'
import { common, createLowlight } from 'lowlight'
import Link from '@tiptap/extension-link'
import { MaekTable } from './table'
import { TaskListShortcut } from './taskListInputRule'
import { SlashCommand } from './slash-command'

const lowlight = createLowlight(common)

export function getEditorExtensions() {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      codeBlock: false, // Use CodeBlockLowlight instead
      dropcursor: false, // Disable default drop cursor (conflicts with tab/explorer drag)
    }),
    Placeholder.configure({
      placeholder: "Type '/' for commands...",
    }),
    Markdown.configure({
      html: false,
      transformPastedText: true,
    }),
    // Task list (checklist) extensions
    TaskList,
    TaskItem.configure({
      nested: true,
    }),
    TaskListShortcut,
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
    // Link extension
    Link.configure({
      openOnClick: false,
      autolink: true,
      linkOnPaste: true,
      HTMLAttributes: {
        class: 'maek-link',
        rel: 'noopener noreferrer',
        target: null,
      },
    }),
    // Slash command menu
    SlashCommand,
  ]
}

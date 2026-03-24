import type { AnyExtension } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import { Markdown } from 'tiptap-markdown'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { TableRow } from '@tiptap/extension-table-row'
import { TableHeader } from '@tiptap/extension-table-header'
import { TableCell } from '@tiptap/extension-table-cell'
import Link from '@tiptap/extension-link'
import { MaekTable } from './table'
import { MaekCodeBlock } from './code-block'
import { TaskListShortcut } from './taskListInputRule'
import { SlashCommand } from './slash-command'
import { TypographyRules } from './typographyRules'
import { MathBlock } from './math-block'

export function getEditorExtensions(): AnyExtension[] {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      codeBlock: false, // Use CodeBlockLowlight instead
      dropcursor: false // Disable default drop cursor (conflicts with tab/explorer drag)
    }),
    Placeholder.configure({
      placeholder: "Type '/' for commands..."
    }),
    Markdown.configure({
      html: true,
      transformPastedText: true,
      transformCopiedText: true
    }),
    // Task list (checklist) extensions
    TaskList,
    TaskItem.configure({
      nested: true
    }),
    TaskListShortcut,
    // Table extensions (MAEK custom table with no manual resize)
    MaekTable,
    TableRow,
    TableHeader,
    TableCell,
    // Code block with syntax highlighting + copy button
    MaekCodeBlock,
    MathBlock,
    // Link extension
    Link.configure({
      openOnClick: false,
      autolink: true,
      linkOnPaste: true,
      HTMLAttributes: {
        class: 'maek-link',
        rel: 'noopener noreferrer',
        target: null
      }
    }),
    // Typography auto-replacements (-> → →, <- → ←)
    TypographyRules,
    // Slash command menu
    SlashCommand
  ]
}

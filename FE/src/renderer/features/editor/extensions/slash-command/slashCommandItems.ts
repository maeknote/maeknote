import type { Editor } from '@tiptap/core'
import {
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  ListChecks,
  Quote,
  Table,
  Code2,
  Minus,
  type LucideIcon,
} from 'lucide-react'

export interface SlashCommandItem {
  title: string
  description: string
  searchTerms: string[]
  icon: LucideIcon
  shortcut?: string
  command: (editor: Editor) => void
}

export const slashCommandItems: SlashCommandItem[] = [
  {
    title: 'Heading 1',
    description: 'Large heading',
    searchTerms: ['h1', 'heading', 'title'],
    icon: Heading1,
    shortcut: '#',
    command: (editor) => editor.chain().focus().toggleHeading({ level: 1 }).run(),
  },
  {
    title: 'Heading 2',
    description: 'Medium heading',
    searchTerms: ['h2', 'heading', 'subtitle'],
    icon: Heading2,
    shortcut: '##',
    command: (editor) => editor.chain().focus().toggleHeading({ level: 2 }).run(),
  },
  {
    title: 'Heading 3',
    description: 'Small heading',
    searchTerms: ['h3', 'heading'],
    icon: Heading3,
    shortcut: '###',
    command: (editor) => editor.chain().focus().toggleHeading({ level: 3 }).run(),
  },
  {
    title: 'Bullet List',
    description: 'Unordered list',
    searchTerms: ['bullet', 'list', 'ul'],
    icon: List,
    shortcut: '-',
    command: (editor) => editor.chain().focus().toggleBulletList().run(),
  },
  {
    title: 'Ordered List',
    description: 'Numbered list',
    searchTerms: ['ordered', 'number', 'list', 'ol'],
    icon: ListOrdered,
    shortcut: '1.',
    command: (editor) => editor.chain().focus().toggleOrderedList().run(),
  },
  {
    title: 'Task List',
    description: 'Checklist with checkboxes',
    searchTerms: ['task', 'todo', 'checklist', 'checkbox'],
    icon: ListChecks,
    shortcut: '[]',
    command: (editor) => editor.chain().focus().toggleTaskList().run(),
  },
  {
    title: 'Quote',
    description: 'Blockquote',
    searchTerms: ['quote', 'blockquote'],
    icon: Quote,
    shortcut: '>',
    command: (editor) => editor.chain().focus().toggleBlockquote().run(),
  },
  {
    title: 'Table',
    description: '3x3 table',
    searchTerms: ['table', 'grid'],
    icon: Table,
    command: (editor) =>
      editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
  {
    title: 'Code Block',
    description: 'Code with syntax highlighting',
    searchTerms: ['code', 'codeblock', 'pre'],
    icon: Code2,
    shortcut: '```',
    command: (editor) => editor.chain().focus().toggleCodeBlock().run(),
  },
  {
    title: 'Divider',
    description: 'Horizontal rule',
    searchTerms: ['divider', 'hr', 'horizontal', 'rule', 'line'],
    icon: Minus,
    shortcut: '---',
    command: (editor) => editor.chain().focus().setHorizontalRule().run(),
  },
]

export function filterSlashItems(query: string): SlashCommandItem[] {
  if (!query) return slashCommandItems

  const lowerQuery = query.toLowerCase()

  return slashCommandItems.filter((item) => {
    if (item.title.toLowerCase().includes(lowerQuery)) return true
    if (item.searchTerms.some((term) => term.includes(lowerQuery))) return true
    return false
  })
}

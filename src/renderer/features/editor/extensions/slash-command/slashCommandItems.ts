import type { ChainedCommands } from '@tiptap/core'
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
  Sigma,
  type LucideIcon
} from 'lucide-react'

export interface SlashCommandItem {
  title: string
  description: string
  searchTerms: string[]
  icon: LucideIcon
  shortcut?: string
  command: (chain: ChainedCommands) => ChainedCommands
}

export const slashCommandItems: SlashCommandItem[] = [
  {
    title: 'Heading 1',
    description: 'Large heading',
    searchTerms: ['h1', 'heading', 'title'],
    icon: Heading1,
    shortcut: '#',
    command: (chain) => chain.toggleHeading({ level: 1 })
  },
  {
    title: 'Heading 2',
    description: 'Medium heading',
    searchTerms: ['h2', 'heading', 'subtitle'],
    icon: Heading2,
    shortcut: '##',
    command: (chain) => chain.toggleHeading({ level: 2 })
  },
  {
    title: 'Heading 3',
    description: 'Small heading',
    searchTerms: ['h3', 'heading'],
    icon: Heading3,
    shortcut: '###',
    command: (chain) => chain.toggleHeading({ level: 3 })
  },
  {
    title: 'Bullet List',
    description: 'Unordered list',
    searchTerms: ['bullet', 'list', 'ul'],
    icon: List,
    shortcut: '-',
    command: (chain) => chain.toggleBulletList()
  },
  {
    title: 'Ordered List',
    description: 'Numbered list',
    searchTerms: ['ordered', 'number', 'list', 'ol'],
    icon: ListOrdered,
    shortcut: '1.',
    command: (chain) => chain.toggleOrderedList()
  },
  {
    title: 'Task List',
    description: 'Checklist with checkboxes',
    searchTerms: ['task', 'todo', 'checklist', 'checkbox'],
    icon: ListChecks,
    shortcut: '[]',
    command: (chain) => chain.toggleTaskList()
  },
  {
    title: 'Quote',
    description: 'Blockquote',
    searchTerms: ['quote', 'blockquote'],
    icon: Quote,
    shortcut: '>',
    command: (chain) => chain.toggleBlockquote()
  },
  {
    title: 'Table',
    description: '3x3 table',
    searchTerms: ['table', 'grid'],
    icon: Table,
    command: (chain) => chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true })
  },
  {
    title: 'Code Block',
    description: 'Code with syntax highlighting',
    searchTerms: ['code', 'codeblock', 'pre'],
    icon: Code2,
    shortcut: '```',
    command: (chain) => chain.setCodeBlock({ language: 'plaintext' })
  },
  {
    title: 'Math Block',
    description: 'Display math rendered with KaTeX',
    searchTerms: ['math', 'equation', 'formula', 'latex', 'katex'],
    icon: Sigma,
    shortcut: '$$',
    command: (chain) => chain.insertContent({ type: 'mathBlock', attrs: { latex: '' } })
  },
  {
    title: 'Divider',
    description: 'Horizontal rule',
    searchTerms: ['divider', 'hr', 'horizontal', 'rule', 'line'],
    icon: Minus,
    shortcut: '---',
    command: (chain) => chain.setHorizontalRule()
  }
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

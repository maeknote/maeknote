import type { AnyExtension } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import { MaekMarkdown } from './markdown'
import TaskItem from '@tiptap/extension-task-item'
import { MaekTaskList } from './taskListMarkdown'
import { TableRow } from '@tiptap/extension-table-row'
import { TableHeader } from '@tiptap/extension-table-header'
import { TableCell } from '@tiptap/extension-table-cell'
import { MaekLink } from './link'
import { MaekTable } from './table'
import { MaekCodeBlock } from './code-block'
import { TaskListShortcut } from './taskListInputRule'
import { SlashCommand } from './slash-command'
import type { SlashCommandRunProps } from './slash-command/slashCommandItems'
import { TypographyRules } from './typographyRules'
import { MathBlock } from './math-block'
import { MathInline } from './math-inline'
import { MaekHeading } from './heading'
import { MaekImage, MaekInlineImage } from './image'
import { NoteLinkTrigger } from './note-link-trigger'
import { SearchHighlight } from './search-highlight'
import { MissingNoteLinks } from './missing-note-links'
import { DocumentAdmission } from './documentAdmission'
import type { MarkdownAdmissionFailure } from '@shared/documentAdmission'
import type { Node } from '@tiptap/pm/model'
import type { DocumentSnapshotReader } from '../utils/lastDocumentSerializer'

interface EditorExtensionConfig {
  notePath: string
  onDocumentRejected?: (issue: MarkdownAdmissionFailure) => void
  readMarkdownSnapshot?: DocumentSnapshotReader<Node>
  assessMarkdownSnapshot?: (markdown: string) => MarkdownAdmissionFailure | null
  onSelectImage?: (props: SlashCommandRunProps) => void | Promise<void>
  onSelectVideo?: (props: SlashCommandRunProps) => void | Promise<void>
  onLinkToNote?: (props: SlashCommandRunProps) => void | Promise<void>
}

export function getEditorExtensions(config: EditorExtensionConfig): AnyExtension[] {
  return [
    StarterKit.configure({
      heading: false,
      codeBlock: false, // Use CodeBlockLowlight instead
      link: false, // MaekLink below; a second 'link' would register twice
      dropcursor: { color: 'var(--color-accent)', width: 2 }
    }),
    MaekHeading,
    Placeholder.configure({
      placeholder: "Type '/' for commands..."
    }),
    MaekMarkdown.configure({
      html: true,
      transformPastedText: true,
      transformCopiedText: true
    }),
    // Task list (checklist) extensions
    MaekTaskList,
    TaskItem.configure({
      nested: true
    }),
    TaskListShortcut,
    // Table extensions (our own table view, without manual column resizing)
    MaekTable,
    TableRow,
    TableHeader,
    TableCell,
    // Code block with syntax highlighting + copy button
    MaekCodeBlock,
    MathInline,
    MathBlock,
    MaekImage.configure({
      notePath: config.notePath
    }),
    MaekInlineImage.configure({ notePath: config.notePath }),
    // Link extension (extended with note link detection)
    MaekLink.configure({
      openOnClick: false,
      autolink: true,
      linkOnPaste: true,
      HTMLAttributes: {
        rel: 'noopener noreferrer',
        target: null
      }
    }),
    // Typography auto-replacements (-> → →, <- → ←)
    TypographyRules,
    // Find-in-note match highlighting (decorations only)
    SearchHighlight,
    // Dims note links whose target file is gone (decorations only)
    MissingNoteLinks,
    DocumentAdmission.configure({
      onRejected: config.onDocumentRejected,
      readSnapshot: config.readMarkdownSnapshot,
      assessSnapshot: config.assessMarkdownSnapshot
    }),
    // [[ trigger for note linking
    NoteLinkTrigger.configure({
      notePath: config.notePath
    }),
    // Slash command menu
    SlashCommand.configure({
      onSelectImage: config.onSelectImage,
      onSelectVideo: config.onSelectVideo,
      onLinkToNote: config.onLinkToNote
    })
  ]
}

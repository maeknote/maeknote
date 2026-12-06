// The slides editor uses the app's Tiptap setup without React: the same
// StarterKit, tables, task lists and the app's Markdown rules (setext off,
// HTML comments kept), so a deck reads and saves exactly like a note.

import type { AnyExtension, EditorOptions } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import { TableKit } from '@tiptap/extension-table'
import TaskItem from '@tiptap/extension-task-item'
import {
  NoteImageBase,
  NoteInlineImageBase
} from '../renderer/features/editor/extensions/image/imageSchema'
import { MaekMarkdown } from '../renderer/features/editor/extensions/markdown'
import { MaekTaskList } from '../renderer/features/editor/extensions/taskListMarkdown'

export function isVideoEvent(event: Event): boolean {
  return event.target instanceof Element && event.target.closest('video') !== null
}

/** Native video controls keep their pointer, key and drag events from the editor. */
export const videoControlEvents: NonNullable<EditorOptions['editorProps']['handleDOMEvents']> = {
  mousedown: (_, event) => isVideoEvent(event),
  keydown: (_, event) => isVideoEvent(event),
  // Dragging a video's timeline would otherwise drag the video node itself.
  dragstart: (_, event) => {
    if (!isVideoEvent(event)) return false
    event.preventDefault()
    return true
  }
}

export function slidesExtensions(placeholder = 'Write a slide…'): AnyExtension[] {
  return [
    StarterKit.configure({
      link: {
        openOnClick: false,
        autolink: true,
        HTMLAttributes: { rel: 'noopener noreferrer', target: null }
      }
    }),
    Placeholder.configure({ placeholder }),
    MaekMarkdown.configure({ html: true, transformPastedText: true, transformCopiedText: true }),
    MaekTaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: false } }),
    NoteImageBase,
    NoteInlineImageBase
  ]
}

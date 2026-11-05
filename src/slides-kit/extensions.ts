// The slides editor uses the app's Tiptap setup without React: the same
// StarterKit, tables, task lists and the app's Markdown rules (setext off,
// HTML comments kept), so a deck reads and saves exactly like a note.

import type { AnyExtension } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import TiptapImage from '@tiptap/extension-image'
import { TableKit } from '@tiptap/extension-table'
import TaskItem from '@tiptap/extension-task-item'
import { serializeBlockImage } from '../renderer/features/editor/extensions/image/imageMarkdown'
import { MaekMarkdown } from '../renderer/features/editor/extensions/markdown'
import { MaekTaskList } from '../renderer/features/editor/extensions/taskListMarkdown'

/** Block image like the app's MaekImage, with a plain DOM view. */
const SlideImage = TiptapImage.extend({
  addStorage() {
    return {
      markdown: {
        serialize: serializeBlockImage,
        parse: {}
      }
    }
  }
})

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
    SlideImage.configure({ inline: false, allowBase64: false })
  ]
}

import { Node, mergeAttributes } from '@tiptap/core'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { defaultMarkdownSerializer } from 'prosemirror-markdown'
import { ImageView } from '../../components/image/ImageView'

interface MaekImageOptions {
  notePath?: string
}

export const MaekImage = Node.create<MaekImageOptions>({
  name: 'image',
  group: 'block',
  inline: false,
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return {
      notePath: ''
    }
  },

  addAttributes() {
    return {
      src: {
        default: ''
      },
      alt: {
        default: null
      },
      title: {
        default: null
      }
    }
  },

  parseHTML() {
    return [
      {
        tag: 'img[src]'
      }
    ]
  },

  renderHTML({ HTMLAttributes }) {
    return ['img', mergeAttributes(HTMLAttributes)]
  },

  addNodeView() {
    return ReactNodeViewRenderer(ImageView)
  },

  addStorage() {
    return {
      markdown: {
        serialize: defaultMarkdownSerializer.nodes.image,
        parse: {
          // Standard markdown image parsing is handled by tiptap-markdown.
        }
      }
    }
  }
})

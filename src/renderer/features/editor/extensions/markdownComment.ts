// SPDX-License-Identifier: MIT

// HTML comments (`<!-- … -->`) survive a round trip through the editor.
//
// tiptap-markdown renders Markdown to HTML and parses that HTML into the
// document, and the HTML parser drops comments. That silently deleted Marp
// directives, speaker notes and any other comment on the first save. Here
// markdown-it turns a comment into a placeholder element carrying the exact
// text, and two atom nodes (block and inline) write it back verbatim.

import { Extension, Node } from '@tiptap/core'
import type MarkdownIt from 'markdown-it'
import type { MarkdownSerializerState } from 'prosemirror-markdown'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'

const ONLY_COMMENTS = /^\s*<!--[\s\S]*?-->(?:\s*<!--[\s\S]*?-->)*\s*$/
const ATTRIBUTE = 'data-md-comment'

const encode = (text: string): string => encodeURIComponent(text)
const decode = (text: string | null): string => {
  try {
    return decodeURIComponent(text ?? '')
  } catch {
    return text ?? ''
  }
}

const MarkdownCommentRules = Extension.create({
  name: 'markdownCommentRules',
  addStorage() {
    return {
      markdown: {
        parse: {
          setup(md: MarkdownIt) {
            const block = md.renderer.rules.html_block
            md.renderer.rules.html_block = (tokens, index, options, env, self) => {
              const content = tokens[index].content
              if (ONLY_COMMENTS.test(content))
                return `<div ${ATTRIBUTE}="${encode(content.trim())}"></div>`
              return block ? block(tokens, index, options, env, self) : content
            }
            const inline = md.renderer.rules.html_inline
            md.renderer.rules.html_inline = (tokens, index, options, env, self) => {
              const content = tokens[index].content
              if (ONLY_COMMENTS.test(content))
                return `<span ${ATTRIBUTE}="${encode(content)}"></span>`
              return inline ? inline(tokens, index, options, env, self) : content
            }
          }
        }
      }
    }
  }
})

/** Shown text: the comment without its markers, on one line. */
function label(content: string): string {
  return content
    .replace(/^<!--\s*/, '')
    .replace(/\s*-->$/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export const MarkdownCommentBlock = Node.create({
  name: 'markdownCommentBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() {
    return { content: { default: '<!-- -->' } }
  },
  parseHTML() {
    return [
      {
        tag: `div[${ATTRIBUTE}]`,
        getAttrs: (element) => ({
          content: decode((element as HTMLElement).getAttribute(ATTRIBUTE))
        })
      }
    ]
  },
  renderHTML({ node }) {
    return [
      'div',
      { [ATTRIBUTE]: encode(node.attrs.content), class: 'md-comment', title: 'HTML comment' },
      label(node.attrs.content) || 'comment'
    ]
  },
  addStorage() {
    return {
      markdown: {
        serialize(state: MarkdownSerializerState, node: ProseMirrorNode) {
          state.write(node.attrs.content)
          state.closeBlock(node)
        },
        parse: {}
      }
    }
  }
})

export const MarkdownCommentInline = Node.create({
  name: 'markdownCommentInline',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes() {
    return { content: { default: '<!-- -->' } }
  },
  parseHTML() {
    return [
      {
        tag: `span[${ATTRIBUTE}]`,
        getAttrs: (element) => ({
          content: decode((element as HTMLElement).getAttribute(ATTRIBUTE))
        })
      }
    ]
  },
  renderHTML({ node }) {
    return [
      'span',
      {
        [ATTRIBUTE]: encode(node.attrs.content),
        class: 'md-comment md-comment-inline',
        title: 'HTML comment'
      },
      label(node.attrs.content) || 'comment'
    ]
  },
  addStorage() {
    return {
      markdown: {
        serialize(state: MarkdownSerializerState, node: ProseMirrorNode) {
          state.write(node.attrs.content)
        },
        parse: {}
      }
    }
  }
})

/** The parse rules and both nodes. */
export const MarkdownComments = [MarkdownCommentRules, MarkdownCommentBlock, MarkdownCommentInline]

// SPDX-License-Identifier: MIT

import type MarkdownIt from 'markdown-it'
import type Token from 'markdown-it/lib/token.mjs'
import { defaultMarkdownSerializer, type MarkdownSerializerState } from 'prosemirror-markdown'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'

/**
 * Markdown for a block image. prosemirror-markdown's image serializer is for
 * inline images and does not end the block, so the next block was written on
 * the same line (`![a](x.png)Next paragraph`, or `![a](x.png)---`, which is no
 * longer a separator). Closing the block keeps the blank line.
 */
export function serializeBlockImage(
  state: MarkdownSerializerState,
  node: ProseMirrorNode,
  parent: ProseMirrorNode,
  index: number
): void {
  serializeInlineImage(state, node, parent, index)
  state.closeBlock(node)
}

export function serializeInlineImage(
  state: MarkdownSerializerState,
  node: ProseMirrorNode,
  parent: ProseMirrorNode,
  index: number
): void {
  const { src, alt, title } = node.attrs
  const normalized = node.type.create(
    {
      ...node.attrs,
      src: String(src ?? ''),
      alt: String(alt ?? ''),
      title: title == null ? null : String(title)
    },
    node.content,
    node.marks
  )
  defaultMarkdownSerializer.nodes.image(state, normalized, parent, index)
}

function hasContent(token: Token): boolean {
  return token.type !== 'text' || token.content.trim() !== ''
}

// tiptap-markdown runs extension setup again for every parse.
const mediaLineParsers = new WeakSet<MarkdownIt>()

/** Keep mixed lines and linked media in their original paragraph. */
export function noteImageLines(md: MarkdownIt): void {
  if (mediaLineParsers.has(md)) return
  mediaLineParsers.add(md)
  md.core.ruler.after('inline', 'maek_note_image_lines', ({ tokens }) => {
    tokens.forEach((token, index) => {
      if (token.type !== 'inline' || !token.children) return
      const paragraph = tokens[index - 1]
      const children = token.children
      const breaks: number[] = []
      for (let i = 0; i < children.length; i++) {
        if (children[i].type === 'softbreak' || children[i].type === 'hardbreak') breaks.push(i)
      }

      let start = 0
      let nesting = 0
      for (const end of [...breaks, children.length]) {
        const line = children.slice(start, end).filter(hasContent)
        const images = line.filter((child) => child.type === 'image')
        const inline = paragraph?.type !== 'paragraph_open' || nesting > 0 || line.length > 1
        if (inline && images.length) {
          images.forEach((image) => image.attrSet('data-inline', ''))
          for (const adjacent of [children[start - 1], children[end]]) {
            if (adjacent?.type === 'softbreak') {
              adjacent.type = 'text'
              adjacent.content = ' '
            }
          }
        }
        if (
          paragraph?.type === 'paragraph_open' &&
          !breaks.length &&
          images.length > 1 &&
          line.length === images.length
        ) {
          paragraph.attrJoin('class', 'maek-media-row')
        }
        nesting += line.reduce((depth, child) => depth + child.nesting, 0)
        start = end + 1
      }
    })
  })
}

// SPDX-License-Identifier: MIT

import { InputRule, mergeAttributes, nodeInputRule } from '@tiptap/core'
import TiptapImage, { inputRegex, type ImageOptions } from '@tiptap/extension-image'
import { noteMediaKind } from '../../../../../shared/noteMedia'
import { serializeBlockImage, serializeInlineImage } from './imageMarkdown'

interface NoteImageOptions extends ImageOptions {
  notePath: string
}

function stringAttribute(name: string) {
  return { default: null, parseHTML: (element: HTMLElement) => element.getAttribute(name) }
}

function mediaTags(inline: boolean, allowBase64: boolean) {
  const placement = inline ? '[data-inline]' : ':not([data-inline])'
  const encoding = allowBase64 ? '' : ':not([src^="data:"])'
  return [{ tag: `img[src]${placement}${encoding}` }, { tag: `video[src]${placement}` }]
}

export const NoteImageBase = TiptapImage.extend<NoteImageOptions>({
  addOptions() {
    return { inline: false, allowBase64: false, HTMLAttributes: {}, resize: false, notePath: '' }
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      src: stringAttribute('src'),
      alt: stringAttribute('alt'),
      title: stringAttribute('title')
    }
  },

  parseHTML() {
    return mediaTags(this.options.inline, this.options.allowBase64)
  },

  renderHTML({ HTMLAttributes }) {
    const attrs = mergeAttributes(
      this.options.HTMLAttributes,
      HTMLAttributes,
      this.options.inline ? { 'data-inline': '' } : {}
    )
    if (noteMediaKind(String(attrs.src ?? '')) === 'video') {
      return ['video', { ...attrs, controls: '', preload: 'metadata', playsinline: '' }]
    }
    return ['img', attrs]
  },

  addInputRules() {
    const inlineType = this.editor.schema.nodes.inlineImage
    if (!inlineType) return this.parent?.() ?? []

    const inlineRule = nodeInputRule({
      find: inputRegex,
      type: inlineType,
      getAttributes: ([, , alt, src, title]) => ({ src, alt, title })
    })
    return [
      new InputRule({
        find: inputRegex,
        handler: (props) => {
          const { state, range, match } = props
          const $from = state.doc.resolve(range.from)
          const start = range.from + match[0].lastIndexOf(match[1])
          if (
            $from.depth === 0 ||
            $from.parent.type.name !== 'paragraph' ||
            start !== $from.start() ||
            range.to !== $from.end() ||
            $from.marks().length
          ) {
            return inlineRule.handler(props)
          }
          const index = $from.index(-1)
          if (!$from.node(-1).canReplaceWith(index, index + 1, this.type)) {
            return inlineRule.handler(props)
          }
          const [, , alt, src, title] = match
          state.tr.replaceWith($from.before(), $from.after(), this.type.create({ src, alt, title }))
          state.tr.scrollIntoView()
        }
      })
    ]
  },

  addStorage() {
    return { markdown: { serialize: serializeBlockImage, parse: {} } }
  }
})

export const NoteInlineImageBase = NoteImageBase.extend({
  name: 'inlineImage',
  atom: true,

  addOptions() {
    return { inline: true, allowBase64: false, HTMLAttributes: {}, resize: false, notePath: '' }
  },

  addCommands() {
    return {}
  },

  addInputRules() {
    return []
  },

  addStorage() {
    return { markdown: { serialize: serializeInlineImage, parse: {} } }
  }
})

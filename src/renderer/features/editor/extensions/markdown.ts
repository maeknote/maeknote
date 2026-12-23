// SPDX-License-Identifier: MIT

import { Markdown } from 'tiptap-markdown'
import { Extension } from '@tiptap/core'
import type MarkdownIt from 'markdown-it'
import { noteImageLines } from './image/imageMarkdown'
import { MarkdownComments } from './markdownComment'

const MarkdownRules = Extension.create({
  name: 'maekMarkdownRules',
  addStorage() {
    return {
      markdown: {
        parse: {
          setup(md: MarkdownIt) {
            md.disable('lheading')
            md.use(noteImageLines)
          }
        }
      }
    }
  }
})

/**
 * Wrapper around `tiptap-markdown`'s Markdown extension that disables
 * setext heading parsing (`lheading` rule in markdown-it).
 *
 * Why: a paragraph immediately followed by an empty bullet line `- ` is
 * interpreted by CommonMark as a setext H2 — the `-` becomes the heading
 * underline and the previous paragraph turns into a heading on round-trip.
 * This app only ever writes ATX headings (`#`, `##`, `###`), so disabling
 * setext is lossless and prevents the empty-bullet-to-heading round-trip
 * bug. Affects both initial content parsing and clipboard paste, since
 * both paths share `editor.storage.markdown.parser.md`.
 */
export const MaekMarkdown = Markdown.extend({
  addExtensions() {
    // Comments (Marp directives, speaker notes) are kept verbatim.
    return [...(this.parent?.() ?? []), MarkdownRules, ...MarkdownComments]
  }
})

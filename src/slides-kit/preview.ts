// Live preview: the saved Markdown, split into slides, each rendered with
// markdown-it into a fixed-size card (1280×720 or 960×720) that CSS scales.
// A simple renderer of our own; Marp themes and directives are not reproduced.

import MarkdownIt from 'markdown-it'
import { noteMediaKind } from '../shared/noteMedia'
import { noteImageLines } from '../renderer/features/editor/extensions/image/imageMarkdown'
import { splitMarkdownFile } from '../shared/frontmatter'
import { splitSlides } from './deck'

const markdown = new MarkdownIt({ html: true, linkify: true })
markdown.disable('lheading')
markdown.use(noteImageLines)

const renderImage = markdown.renderer.rules.image
markdown.renderer.rules.image = (tokens, index, options, env, renderer) => {
  const token = tokens[index]
  if (noteMediaKind(token.attrGet('src') ?? '') !== 'video') {
    return renderImage?.(tokens, index, options, env, renderer) ?? ''
  }
  token.tag = 'video'
  token.nesting = 1
  token.attrSet('controls', '')
  token.attrSet('preload', 'metadata')
  token.attrSet('playsinline', '')
  token.attrSet(
    'aria-label',
    renderer.renderInlineAsText(token.children ?? [], options, env) || 'Video'
  )
  return renderer.renderToken(tokens, index, options) + '</video>'
}

export interface DeckMeta {
  title: string
  paginate: boolean
  /** Slide size in CSS pixels. */
  width: number
  height: number
}

export interface RenderedSlide {
  html: string
  /** Only headings and at most one short paragraph: laid out as a title slide. */
  title: boolean
}

/**
 * The few deck settings the preview reads (`title`, `paginate`, `size`) from
 * top-level `key: value` lines. Not a YAML parser: the kit leaves the
 * frontmatter text alone and only needs these scalars.
 */
export function deckMeta(raw: string): DeckMeta {
  const { frontmatterRaw } = splitMarkdownFile(raw)
  const data: Record<string, string> = {}
  for (const line of (frontmatterRaw ?? '').split(/\r?\n/)) {
    const match = /^([A-Za-z_][\w-]*):\s*(.*?)\s*$/.exec(line)
    if (match) data[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2')
  }
  return {
    title: data.title ?? '',
    paginate: data.paginate === 'true',
    width: data.size === '4:3' ? 960 : 1280,
    height: 720
  }
}

function isTitleSlide(source: string): boolean {
  const tokens = markdown.parse(source, {})
  const blocks = tokens.filter((token) => token.level === 0 && token.type.endsWith('_open'))
  const paragraphs = blocks.filter((token) => token.type === 'paragraph_open').length
  const headings = blocks.filter((token) => token.type === 'heading_open').length
  return headings > 0 && paragraphs <= 1 && blocks.length === headings + paragraphs
}

/** Renders every slide of a deck file (frontmatter included in `raw`). */
export function renderDeck(raw: string): RenderedSlide[] {
  const { body } = splitMarkdownFile(raw)
  return splitSlides(body).map((source) => ({
    html: markdown.render(source),
    title: isTitleSlide(source)
  }))
}

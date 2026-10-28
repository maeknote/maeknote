import { Extension } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { findMatches, type SearchOptions } from '../components/preview/pdfSearchModel'

/**
 * Find-in-note highlighting. Matches are shown with decorations only, so the
 * document, saved Markdown and undo history are never touched.
 */

export interface SearchRange {
  from: number
  to: number
}

export interface SearchHighlightState {
  query: string
  matches: SearchRange[]
  /** Index into `matches` of the current match, or -1. */
  current: number
  decorations: DecorationSet
}

/**
 * Plugin meta: set a query (the current match becomes the first one at or
 * after `anchor`), or move to another match by index.
 */
export type SearchMeta = { query: string; anchor?: number } | { current: number }

export const searchHighlightKey = new PluginKey<SearchHighlightState>('maekSearchHighlight')

const SEARCH_OPTIONS: SearchOptions = { normalizeWhitespace: true }
/** Stands in for inline nodes without text (images, math) so they never match. */
const OBJECT_CHAR = '￼'

/**
 * Find matches inside each textblock (paragraphs, headings, list items, table
 * cells, code blocks). Text is matched per block, the way a reader sees it;
 * a match never spans two blocks.
 */
export function findDocumentMatches(doc: ProseMirrorNode, query: string): SearchRange[] {
  if (!query.trim()) return []
  const ranges: SearchRange[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    let text = ''
    // Document position of every character in `text`.
    const positions: number[] = []
    node.forEach((child, offset) => {
      const childPos = pos + 1 + offset
      if (child.isText) {
        const value = child.text ?? ''
        for (let index = 0; index < value.length; index += 1) positions.push(childPos + index)
        text += value
      } else {
        positions.push(childPos)
        text += child.type.name === 'hardBreak' ? '\n' : OBJECT_CHAR
      }
    })
    for (const match of findMatches([{ pageIndex: 0, text }], query, SEARCH_OPTIONS)) {
      const from = positions[match.start]
      const to = positions[match.start + match.length - 1] + 1
      ranges.push({ from, to })
    }
    return false
  })
  return ranges
}

function buildDecorations(
  doc: ProseMirrorNode,
  matches: SearchRange[],
  current: number
): DecorationSet {
  if (matches.length === 0) return DecorationSet.empty
  return DecorationSet.create(
    doc,
    matches.map((range, index) =>
      Decoration.inline(range.from, range.to, {
        class:
          index === current ? 'maek-search-match maek-search-match-active' : 'maek-search-match'
      })
    )
  )
}

function emptyState(): SearchHighlightState {
  return { query: '', matches: [], current: -1, decorations: DecorationSet.empty }
}

function clampCurrent(current: number, total: number): number {
  if (total === 0) return -1
  return Math.min(Math.max(current, 0), total - 1)
}

/** First match at or after `pos`, wrapping to the first match. */
export function matchIndexFrom(matches: SearchRange[], pos: number): number {
  if (matches.length === 0) return -1
  const index = matches.findIndex((range) => range.from >= pos)
  return index === -1 ? 0 : index
}

export const SearchHighlight = Extension.create({
  name: 'searchHighlight',

  addProseMirrorPlugins() {
    return [
      new Plugin<SearchHighlightState>({
        key: searchHighlightKey,
        state: {
          init: emptyState,
          apply(tr: Transaction, previous: SearchHighlightState, _old, next: EditorState) {
            const meta = tr.getMeta(searchHighlightKey) as SearchMeta | undefined
            if (meta && 'query' in meta) {
              const matches = findDocumentMatches(next.doc, meta.query)
              const current = matchIndexFrom(matches, meta.anchor ?? 0)
              return {
                query: meta.query,
                matches,
                current,
                decorations: buildDecorations(next.doc, matches, current)
              }
            }
            if (meta) {
              const current = clampCurrent(meta.current, previous.matches.length)
              return {
                ...previous,
                current,
                decorations: buildDecorations(next.doc, previous.matches, current)
              }
            }
            if (tr.docChanged && previous.query) {
              // Keep the current match near where it was after an edit.
              const anchor =
                previous.current >= 0 ? tr.mapping.map(previous.matches[previous.current].from) : 0
              const matches = findDocumentMatches(next.doc, previous.query)
              const current = matchIndexFrom(matches, anchor)
              return {
                ...previous,
                matches,
                current,
                decorations: buildDecorations(next.doc, matches, current)
              }
            }
            return previous
          }
        },
        props: {
          decorations(state) {
            return searchHighlightKey.getState(state)?.decorations ?? DecorationSet.empty
          }
        }
      })
    ]
  }
})

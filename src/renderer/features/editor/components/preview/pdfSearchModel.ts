/**
 * Pure full-document PDF search model.
 *
 * The preview renders pages through a custom virtualization layer rather than
 * PDF.js's `PDFViewer`, so instead of wiring `PDFFindController` (which is
 * coupled to that viewer) we reuse the same ideas it relies on — per-page text
 * built from the text-content items, query/content normalization with an
 * offset map back to the original text, and mapping each match onto the text
 * items it covers — in a standalone, testable module. The UI layer owns
 * scrolling and drawing highlights; this module owns the match math.
 */

/** Text content of one page, in reading order. */
export interface PageText {
  pageIndex: number
  text: string
  /**
   * Start offset in `text` of each text-content item (the same items, in the
   * same order, that the PDF.js TextLayer renders as spans). Optional so plain
   * text pages can be searched without item mapping.
   */
  itemStarts?: number[]
  /** End offset (exclusive) in `text` of each text-content item. */
  itemEnds?: number[]
}

export interface SearchMatch {
  /** Zero-based page the match is on. */
  pageIndex: number
  /** Character offset of the match start within the page's original text. */
  start: number
  /** Match length in characters within the page's original text. */
  length: number
}

/** Part of one match that falls inside one text-content item. */
export interface HighlightSegment {
  /** Index of the text item (and TextLayer span) on the page. */
  itemIndex: number
  /** Start offset within the item's string. */
  from: number
  /** End offset (exclusive) within the item's string. */
  to: number
  /** True for the current match. */
  active: boolean
}

export interface SearchOptions {
  caseSensitive?: boolean
  /** Collapse runs of whitespace (incl. newlines) to a single space. */
  normalizeWhitespace?: boolean
}

interface NormalizedText {
  text: string
  /** Original offset of the character that produced each normalized character. */
  map: number[]
}

/**
 * Normalize text and keep, for every normalized character, the offset of the
 * original character it came from. Case folding, Unicode decomposition with
 * combining marks stripped (so "café" matches "cafe") and whitespace collapsing
 * all change string length, so offsets must be mapped back explicitly.
 */
function normalizeWithMap(input: string, options: SearchOptions): NormalizedText {
  let text = ''
  const map: number[] = []
  let offset = 0
  for (const char of input) {
    if (options.normalizeWhitespace && /\s/.test(char)) {
      if (!text.endsWith(' ')) {
        text += ' '
        map.push(offset)
      }
    } else {
      let normalized = char.normalize('NFD').replace(/[̀-ͯ]/g, '')
      if (!options.caseSensitive) normalized = normalized.toLowerCase()
      for (let index = 0; index < normalized.length; index += 1) map.push(offset)
      text += normalized
    }
    offset += char.length
  }
  return { text, map }
}

/** Normalize text for matching (see `normalizeWithMap`). */
export function normalizeText(input: string, options: SearchOptions = {}): string {
  return normalizeWithMap(input, options).text
}

/**
 * Build a page's searchable text from its text-content items. Items are
 * concatenated as PDF.js's find controller does: no separator between items
 * (PDF.js already emits the spaces), a newline after items that end a line.
 */
export function buildPageText(
  pageIndex: number,
  items: ReadonlyArray<{ str: string; hasEOL: boolean }>
): PageText {
  let text = ''
  const itemStarts: number[] = []
  const itemEnds: number[] = []
  for (const item of items) {
    itemStarts.push(text.length)
    text += item.str
    itemEnds.push(text.length)
    if (item.hasEOL) text += '\n'
  }
  return { pageIndex, text, itemStarts, itemEnds }
}

/** A page with its normalized text cached for repeated queries. */
export interface PreparedPage {
  page: PageText
  normalized: NormalizedText
}

export function preparePages(pages: PageText[], options: SearchOptions = {}): PreparedPage[] {
  return pages.map((page) => ({ page, normalized: normalizeWithMap(page.text, options) }))
}

/**
 * Find every occurrence of `query` in prepared pages, in document order.
 * Offsets in the result point into each page's original text. Overlapping
 * matches are not returned (search advances past each hit), matching typical
 * viewer behavior.
 */
export function findPreparedMatches(
  prepared: PreparedPage[],
  query: string,
  options: SearchOptions = {}
): SearchMatch[] {
  const needle = normalizeText(query, options)
  if (needle.length === 0) return []

  const matches: SearchMatch[] = []
  for (const { page, normalized } of prepared) {
    const { text: haystack, map } = normalized
    let from = 0
    for (;;) {
      const index = haystack.indexOf(needle, from)
      if (index === -1) break
      const start = map[index]
      const last = map[index + needle.length - 1]
      const lastLength = (page.text.codePointAt(last) ?? 0) > 0xffff ? 2 : 1
      matches.push({ pageIndex: page.pageIndex, start, length: last + lastLength - start })
      from = index + needle.length
    }
  }
  return matches
}

/** Find every occurrence of `query` across the document, in document order. */
export function findMatches(
  pages: PageText[],
  query: string,
  options: SearchOptions = {}
): SearchMatch[] {
  return findPreparedMatches(preparePages(pages, options), query, options)
}

/**
 * Split one page's matches into per-item highlight segments. `matches` must be
 * on `page`, sorted by start and non-overlapping (as `findMatches` returns).
 * A match that spans several items (e.g. across a line break) yields one
 * segment per item; separators between items are not highlighted.
 */
export function pageHighlightSegments(
  page: PageText,
  matches: ReadonlyArray<SearchMatch & { active?: boolean }>
): HighlightSegment[] {
  const starts = page.itemStarts
  const ends = page.itemEnds
  if (!starts || !ends) return []

  const segments: HighlightSegment[] = []
  let item = 0
  for (const match of matches) {
    const matchEnd = match.start + match.length
    while (item < starts.length && ends[item] <= match.start) item += 1
    for (let index = item; index < starts.length && starts[index] < matchEnd; index += 1) {
      const from = Math.max(match.start, starts[index]) - starts[index]
      const to = Math.min(matchEnd, ends[index]) - starts[index]
      if (to > from) {
        segments.push({ itemIndex: index, from, to, active: match.active === true })
      }
    }
  }
  return segments
}

/**
 * Advance the current match index with wrap-around cycling.
 *
 * `current` is the current index or -1 when nothing is selected yet. Returns -1
 * when there are no matches. Forward from the last wraps to the first; backward
 * from the first wraps to the last.
 */
export function cycleMatchIndex(current: number, total: number, direction: 1 | -1): number {
  if (total <= 0) return -1
  if (current < 0) return direction === 1 ? 0 : total - 1
  return (current + direction + total) % total
}

/** Human-readable match position label, e.g. "3 / 12" or "No results". */
export function matchStatusLabel(current: number, total: number): string {
  if (total === 0) return 'No results'
  if (current < 0) return `${total} match${total === 1 ? '' : 'es'}`
  return `${current + 1} / ${total}`
}

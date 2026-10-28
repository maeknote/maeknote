import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import {
  buildPageText,
  cycleMatchIndex,
  findPreparedMatches,
  matchStatusLabel,
  pageHighlightSegments,
  preparePages,
  type HighlightSegment,
  type PageText,
  type SearchMatch,
  type SearchOptions
} from './pdfSearchModel'

/**
 * Text-content options shared by search extraction and the rendered text
 * layer. They must match so search item indexes line up with TextLayer spans.
 * Same values as the PDF.js viewer's TextLayerBuilder.
 */
export const PDF_TEXT_CONTENT_PARAMS = {
  includeMarkedContent: true,
  disableNormalization: true
} as const

export interface PdfSearchState {
  /** Current query string. */
  query: string
  setQuery: (value: string) => void
  /** All matches in document order. */
  matches: SearchMatch[]
  /** Index into `matches` of the active match, or -1. */
  current: number
  /** The active match, or null. */
  activeMatch: SearchMatch | null
  /** Highlight segments per page index (pages without matches are absent). */
  segmentsByPage: ReadonlyMap<number, HighlightSegment[]>
  /** "3 / 12" / "No results" / "12 matches". */
  statusLabel: string
  /** True while page text is still being extracted. */
  indexing: boolean
  /** Move to the next/previous match (wrap-around). */
  step: (direction: 1 | -1) => void
  /** Clear the query and matches. */
  reset: () => void
}

const SEARCH_OPTIONS: SearchOptions = { normalizeWhitespace: true }

/**
 * Extracts every page's text once per document (lazily, after mount) and
 * computes matches for the current query via the pure search model. Matches
 * cover the whole document, not just the pages currently in the DOM.
 */
export function usePdfSearch(document: PDFDocumentProxy | null): PdfSearchState {
  const [pages, setPages] = useState<PageText[]>([])
  const [indexing, setIndexing] = useState(false)
  const [query, setQueryState] = useState('')
  const [current, setCurrent] = useState(-1)
  const extractedForRef = useRef<PDFDocumentProxy | null>(null)

  // Extract page text once per document. Cancelled if the document changes.
  useEffect(() => {
    if (!document) {
      setPages([])
      extractedForRef.current = null
      return
    }
    if (extractedForRef.current === document) return
    let cancelled = false
    setIndexing(true)
    const extract = async (): Promise<void> => {
      const collected: PageText[] = []
      for (let pageNumber = 1; pageNumber <= document.numPages && !cancelled; pageNumber += 1) {
        const page = await document.getPage(pageNumber)
        const content = await page.getTextContent(PDF_TEXT_CONTENT_PARAMS)
        const items = content.items.flatMap((item) =>
          'str' in item ? [{ str: item.str, hasEOL: item.hasEOL }] : []
        )
        collected.push(buildPageText(pageNumber - 1, items))
        page.cleanup()
      }
      if (cancelled) return
      extractedForRef.current = document
      setPages(collected)
      setIndexing(false)
    }
    void extract().catch((error: unknown) => {
      if (!cancelled) {
        console.error('[usePdfSearch] text extraction failed:', error)
        setIndexing(false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [document])

  const prepared = useMemo(() => preparePages(pages, SEARCH_OPTIONS), [pages])
  const pagesByIndex = useMemo(() => new Map(pages.map((page) => [page.pageIndex, page])), [pages])

  const matches = useMemo(
    () => (query ? findPreparedMatches(prepared, query, SEARCH_OPTIONS) : []),
    [prepared, query]
  )

  // Reset the active match whenever the query or match set changes.
  useEffect(() => {
    setCurrent(matches.length > 0 ? 0 : -1)
  }, [matches])

  const segmentsByPage = useMemo(() => {
    const grouped = new Map<number, Array<SearchMatch & { active: boolean }>>()
    matches.forEach((match, index) => {
      const list = grouped.get(match.pageIndex) ?? []
      list.push({ ...match, active: index === current })
      grouped.set(match.pageIndex, list)
    })
    const result = new Map<number, HighlightSegment[]>()
    for (const [pageIndex, pageMatches] of grouped) {
      const page = pagesByIndex.get(pageIndex)
      if (page) result.set(pageIndex, pageHighlightSegments(page, pageMatches))
    }
    return result
  }, [matches, current, pagesByIndex])

  const setQuery = useCallback((value: string) => {
    setQueryState(value)
  }, [])

  const step = useCallback(
    (direction: 1 | -1) => {
      setCurrent((index) => cycleMatchIndex(index, matches.length, direction))
    },
    [matches.length]
  )

  const reset = useCallback(() => {
    setQueryState('')
    setCurrent(-1)
  }, [])

  const activeMatch = current >= 0 && current < matches.length ? matches[current] : null

  return {
    query,
    setQuery,
    matches,
    current,
    activeMatch,
    segmentsByPage,
    statusLabel: matchStatusLabel(current, matches.length),
    indexing,
    step,
    reset
  }
}

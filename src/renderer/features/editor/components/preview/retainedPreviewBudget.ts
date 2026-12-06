import type { PreviewFormat } from '../../types'

/**
 * Memory a mounted preview holds, as reported by its pane.
 *
 * Estimates, not exact limits: canvases count as pixels × 4, strings as
 * 2 bytes per character, and decoded images as pixels × 4. GPU textures,
 * DOM nodes, and engine overhead are not included.
 */
export interface PreviewResourceReport {
  /** Source bytes shown by the view. Buffers shared with the cache or another view count once. */
  source: ArrayBuffer | null
  /** Memory held besides the source: canvases, decoded images, converted output, PDF worker copy. */
  renderBytes: number
}

export interface RetainedPreviewEntry {
  key: string
  format: PreviewFormat | null
  lastUsed: number
  /** Currently shown. Active views are never evicted. */
  active: boolean
  /** Holds state that must not be dropped (e.g. an unsaved or saving CSV). */
  pinned: boolean
  report?: PreviewResourceReport
}

export const RETAINED_PREVIEW_LIMITS = {
  /** Mounted views, active ones included. */
  maxViews: 8,
  /** Unique source bytes across mounted views. */
  sourceBytes: 128 * 1024 * 1024,
  /**
   * Unique source bytes plus render estimates. Set from the stage 4 PDF
   * measurements: a shown PDF holds ~4–5 MB of canvas at 1x and ~4x that at
   * 2x, a hidden PDF holds none, and a capped oversize page holds ~134 MB.
   */
  totalBytes: 256 * 1024 * 1024
} as const

/**
 * Formats whose views can be dropped for memory and rebuilt from the source.
 * HTML keeps its iframe identity and CSV its editing view, so byte budgets do
 * not evict them; only the view-count limit does, as before.
 */
const BUDGET_EVICTABLE: ReadonlySet<PreviewFormat> = new Set([
  'pdf',
  'image',
  'video',
  'docx',
  'pptx',
  'xlsx',
  'text',
  'code'
])

export interface RetainedPreviewPlan {
  evict: string[]
  sourceBytes: number
  totalBytes: number
  /** True when the views that cannot be evicted alone exceed a byte budget. */
  overBudget: boolean
}

function totals(entries: RetainedPreviewEntry[]): { sourceBytes: number; totalBytes: number } {
  const sources = new Set<ArrayBuffer>()
  let renderBytes = 0
  for (const entry of entries) {
    if (entry.report?.source) sources.add(entry.report.source)
    renderBytes += entry.report?.renderBytes ?? 0
  }
  let sourceBytes = 0
  for (const source of sources) sourceBytes += source.byteLength
  return { sourceBytes, totalBytes: sourceBytes + renderBytes }
}

/** Picks least recently used inactive views to drop until every limit holds. */
export function planRetainedPreviews(
  entries: RetainedPreviewEntry[],
  limits: typeof RETAINED_PREVIEW_LIMITS = RETAINED_PREVIEW_LIMITS
): RetainedPreviewPlan {
  let kept = [...entries]
  const evict: string[] = []
  const candidates = entries
    .filter((entry) => !entry.active && !entry.pinned)
    .sort((a, b) => a.lastUsed - b.lastUsed)

  let current = totals(kept)
  for (const candidate of candidates) {
    const overCount = kept.length > limits.maxViews
    const overBytes =
      current.sourceBytes > limits.sourceBytes || current.totalBytes > limits.totalBytes
    if (!overCount && !overBytes) break
    // Byte budgets drop only rebuildable formats; the count limit drops any.
    if (!overCount && !(candidate.format && BUDGET_EVICTABLE.has(candidate.format))) continue
    kept = kept.filter((entry) => entry !== candidate)
    evict.push(candidate.key)
    current = totals(kept)
  }

  return {
    evict,
    ...current,
    overBudget: current.sourceBytes > limits.sourceBytes || current.totalBytes > limits.totalBytes
  }
}

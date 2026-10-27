// Pure helpers for the unified sidebar scroll.
//
// One shared scroller holds the Favorites list and the Files tree, and each
// section header sticks at the top. The tree stays virtualized: it renders in a
// sticky, viewport-sized window, and the shared scrollTop is translated into
// the tree's own scroll offset. Kept free of React and the DOM for testing.

/** Row height (px) of the virtualized tree; mirrors FileTree. */
export const TREE_ROW_HEIGHT = 28
/** Height (px) of each sticky section header (Favorites / Files). */
export const SECTION_HEADER_HEIGHT = 32

export function clamp(value: number, min: number, max: number): number {
  if (max < min) return min
  return Math.min(max, Math.max(min, value))
}

/**
 * Height of the tree's sticky window. Until the tree content is measured it
 * takes all the room below the headers; afterwards it never exceeds the content.
 */
export function treeViewportHeight(
  contentHeight: number,
  scrollerHeight: number,
  headerStackHeight: number
): number {
  const available = Math.max(0, scrollerHeight - headerStackHeight)
  return contentHeight > 0 ? Math.min(contentHeight, available) : available
}

/**
 * Shared scrollTop -> tree offset. `filesTop` is the shared scrollTop at which
 * the first tree row sits right under the stacked headers. Above it (still in
 * Favorites) the tree stays at offset 0.
 */
export function treeOffsetForScroll(
  scrollTop: number,
  filesTop: number,
  maxTreeOffset: number
): number {
  return clamp(scrollTop - filesTop, 0, Math.max(0, maxTreeOffset))
}

/**
 * Shared scrollTop that brings a tree row into view, or null when it is
 * already fully visible below the headers. Out-of-view rows are centered.
 */
export function revealRowScrollTop(params: {
  rowIndex: number
  scrollTop: number
  filesTop: number
  headerStackHeight: number
  scrollerHeight: number
  rowHeight?: number
}): number | null {
  const { rowIndex, scrollTop, filesTop, headerStackHeight, scrollerHeight } = params
  const rowHeight = params.rowHeight ?? TREE_ROW_HEIGHT
  const rowTop = filesTop + rowIndex * rowHeight
  // Row's distance from the scroller top: headers cover the first headerStackHeight px.
  const visualTop = headerStackHeight + rowTop - scrollTop
  if (visualTop >= headerStackHeight && visualTop + rowHeight <= scrollerHeight) return null
  const available = Math.max(rowHeight, scrollerHeight - headerStackHeight)
  return Math.max(0, rowTop - (available - rowHeight) / 2)
}

/**
 * Keep the visible tree rows still when content above Files changes height
 * (a favorite added or removed). Only applies while scrolled into Files; at
 * the very start of Files (e.g. the top of a sidebar with no favorites) the
 * new content stays in view instead.
 */
export function anchoredScrollTop(
  scrollTop: number,
  previousFilesTop: number,
  nextFilesTop: number
): number | null {
  if (scrollTop <= previousFilesTop || nextFilesTop === previousFilesTop) return null
  return Math.max(0, scrollTop + nextFilesTop - previousFilesTop)
}

/** WheelEvent delta in pixels (mouse wheels may report lines or pages). */
export function wheelDeltaPixels(deltaY: number, deltaMode: number, pageHeight: number): number {
  if (deltaMode === 1) return deltaY * TREE_ROW_HEIGHT
  if (deltaMode === 2) return deltaY * Math.max(0, pageHeight)
  return deltaY
}

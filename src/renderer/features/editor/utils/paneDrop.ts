import type { PersistedLayoutNode, PersistedViewGroup } from '@shared/types'
import { pathKey } from '@shared/pathKey'
import {
  insertPane,
  MAX_SPLIT_PANES,
  movePane,
  swapPanes,
  treeShape,
  type LayoutEdge
} from '@shared/layoutTree'
import type { PaneDragSource } from '@renderer/shared/stores/paneDragStore'

export type PaneDropZone = 'center' | LayoutEdge
export type PaneDropEdge = LayoutEdge

export type PaneDropIntent =
  /** `edge` is set when the refused drop was aimed at an edge, so the preview shows that side. */
  | { kind: 'invalid'; targetId: string; reason: string; edge?: PaneDropEdge }
  | { kind: 'same'; targetId: string }
  | { kind: 'focus'; targetId: string; documentId: string }
  | {
      kind: 'open' | 'replace'
      targetId: string
      documentId: string
      fromViewId?: string
      copy: boolean
    }
  | { kind: 'move' | 'swap'; targetId: string; sourceId: string }
  | {
      kind: 'split'
      targetId: string
      edge: PaneDropEdge
      documentId: string
      tree: PersistedLayoutNode
      newPaneId: string
      fromViewId?: string
      copy: boolean
    }
  | {
      kind: 'relocate'
      targetId: string
      edge: PaneDropEdge
      sourceId: string
      tree: PersistedLayoutNode
    }

export type PaneDropFile = { id: string; isDir: boolean; isDatabase?: boolean }
export type PaneDropPointer = { zone: PaneDropZone; copy: boolean; newPaneId: string }

const CENTER: PaneDropPointer = { zone: 'center', copy: false, newPaneId: '' }
/** Edge bands are 35% of the pane, kept between these sizes; the middle 30% stays center. */
const BAND_SHARE = 0.35
const BAND_MIN = 40
const BAND_MAX = 320
/** An edge already chosen holds until the pointer is this far past its band. */
const BAND_HOLD = 8

/** Which part of a pane the pointer is over: the middle or one of four edge bands. */
export function paneDropZone(
  size: { width: number; height: number },
  point: { x: number; y: number },
  previous: PaneDropZone | null
): PaneDropZone {
  const band = (length: number): number =>
    Math.min(BAND_MAX, Math.max(BAND_MIN, length * BAND_SHARE))
  const bands: Record<LayoutEdge, number> = {
    left: band(size.width),
    right: band(size.width),
    top: band(size.height),
    bottom: band(size.height)
  }
  const distance: Record<LayoutEdge, number> = {
    left: point.x,
    right: size.width - point.x,
    top: point.y,
    bottom: size.height - point.y
  }
  if (previous && previous !== 'center' && distance[previous] <= bands[previous] + BAND_HOLD)
    return previous
  let best: PaneDropZone = 'center'
  let score = Infinity
  for (const edge of ['left', 'right', 'top', 'bottom'] as const) {
    if (distance[edge] >= bands[edge]) continue
    // Corners go to the edge that is relatively closest.
    const relative = distance[edge] / bands[edge]
    if (relative < score) {
      best = edge
      score = relative
    }
  }
  return best
}

/** The same interpretation drives both the preview and the atomic drop. */
export function resolvePaneDrop(
  view: PersistedViewGroup,
  source: PaneDragSource,
  targetId: string,
  file?: PaneDropFile,
  pointer: PaneDropPointer = CENTER
): PaneDropIntent {
  const target = view.panes.find((pane) => pane.id === targetId)
  const invalid = (reason: string): PaneDropIntent => ({ kind: 'invalid', targetId, reason })
  if (!target) return invalid('This pane is no longer available')
  // An empty slot only ever opens; it has no edges.
  const zone = target.activeTabId ? pointer.zone : 'center'
  if (source.kind === 'pane') {
    const origin = view.panes.find((pane) => pane.id === source.paneId)
    if (!origin || origin.activeTabId !== source.documentId)
      return invalid('The source note has changed')
    if (origin.id === target.id) return { kind: 'same', targetId }
    if (zone === 'center')
      return { kind: target.activeTabId ? 'swap' : 'move', sourceId: origin.id, targetId }
    const tree = movePane(view.tree, origin.id, target.id, zone)
    if (treeShape(tree) === treeShape(view.tree)) return { kind: 'same', targetId }
    return { kind: 'relocate', targetId, edge: zone, sourceId: origin.id, tree }
  }
  let documentId: string
  let fromViewId: string | undefined
  if (source.kind === 'view') {
    if (!source.single) return invalid('Reorder tabs in the tab bar')
    if (source.single.viewId === view.id) return { kind: 'same', targetId }
    documentId = source.single.documentId
    fromViewId = source.single.viewId
  } else {
    if (source.ids.length !== 1) return invalid('Choose one workspace file')
    if (!file || file.id !== source.ids[0])
      return invalid('This workspace file is no longer available')
    if (file.isDir && !file.isDatabase) return invalid('Choose a file or a database')
    documentId = file.id
  }
  // A note already on screen is focused, never duplicated, whatever part of a pane is hovered.
  const existing = view.panes.find(
    (pane) => pane.activeTabId && pathKey(pane.activeTabId) === pathKey(documentId)
  )
  if (existing) return { kind: 'focus', targetId: existing.id, documentId: existing.activeTabId! }
  const copy = !!fromViewId && pointer.copy
  if (zone === 'center') {
    // Switching to another single tab is a tab click; only an edge makes a split.
    if (fromViewId && view.panes.length === 1) return invalid('Drop on an edge to split')
    return {
      kind: target.activeTabId ? 'replace' : 'open',
      targetId,
      documentId,
      ...(fromViewId ? { fromViewId } : {}),
      copy
    }
  }
  if (view.panes.length >= MAX_SPLIT_PANES)
    return { kind: 'invalid', targetId, reason: 'Up to 4 panes in a split', edge: zone }
  if (!pointer.newPaneId || view.panes.some((pane) => pane.id === pointer.newPaneId))
    return invalid('This pane is no longer available')
  return {
    kind: 'split',
    targetId,
    edge: zone,
    documentId,
    tree: insertPane(view.tree, target.id, zone, pointer.newPaneId),
    newPaneId: pointer.newPaneId,
    ...(fromViewId ? { fromViewId } : {}),
    copy
  }
}

/** Center drops of a pane grip: the two entries trade places, IDs and empty slots kept. */
export function relocatePanes(
  view: PersistedViewGroup,
  intent: Extract<PaneDropIntent, { kind: 'move' | 'swap' }>
): { panes: PersistedViewGroup['panes']; tree: PersistedLayoutNode } {
  const source = view.panes.find((pane) => pane.id === intent.sourceId)
  const target = view.panes.find((pane) => pane.id === intent.targetId)
  if (!source || !target) return { panes: view.panes, tree: view.tree }
  return {
    panes: view.panes.map((pane) =>
      pane.id === source.id ? target : pane.id === target.id ? source : pane
    ),
    tree: swapPanes(view.tree, source.id, target.id)
  }
}

/** Resize and focus updates do not invalidate an otherwise unchanged composition. */
export function paneDropViewKey(view: PersistedViewGroup | undefined): string {
  return JSON.stringify(
    view && [view.id, treeShape(view.tree), view.panes.map((pane) => [pane.id, pane.activeTabId])]
  )
}

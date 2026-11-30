import type { EditorSplitLayout } from '../types'
import { presetPaneCount } from '@shared/layoutTree'

export interface ViewPane {
  id: string
  documentId: string | null
}

export type ViewGroup =
  | { id: string; kind: 'single'; pane: ViewPane & { documentId: string } }
  | {
      id: string
      kind: 'split'
      /** Null when the tree is not a preset shape. */
      layout: Exclude<EditorSplitLayout, 'single'> | null
      panes: ViewPane[]
      activePaneId: string
    }

export function viewPanes(view: ViewGroup): ViewPane[] {
  return view.kind === 'single' ? [view.pane] : view.panes
}

export function findDocumentView(
  views: ViewGroup[],
  activeViewId: string | null,
  documentId: string
): { viewId: string; paneId: string } | null {
  const current = views.find((view) => view.id === activeViewId)
  const single = views.find((view) => view.kind === 'single' && view.pane.documentId === documentId)
  const containing = views.find((view) =>
    viewPanes(view).some((pane) => pane.documentId === documentId)
  )
  const view = [current, single, containing].find(
    (candidate) => candidate && viewPanes(candidate).some((pane) => pane.documentId === documentId)
  )
  if (!view) return null
  const pane = viewPanes(view).find((candidate) => candidate.documentId === documentId)
  return pane ? { viewId: view.id, paneId: pane.id } : null
}

/** Change only this view and return documents displaced by the smaller layout. */
export function changeViewLayout(
  view: ViewGroup,
  layout: EditorSplitLayout,
  createPaneId: () => string
): { view: ViewGroup; displaced: string[] } {
  if ((view.kind === 'single' ? 'single' : view.layout) === layout) {
    return { view, displaced: [] }
  }
  // Panes arrive in reading order, so the first ones keep their place in the preset.
  const panes = viewPanes(view)
  const active =
    view.kind === 'single' ? view.pane : panes.find((pane) => pane.id === view.activePaneId)
  const count = presetPaneCount(layout)
  const selected = panes.slice(0, count)
  if (active?.documentId && !selected.some((pane) => pane.id === active.id)) {
    selected[count - 1] = active
  }
  const displaced = panes
    .filter((pane) => !selected.some((candidate) => candidate.id === pane.id))
    .flatMap((pane) => (pane.documentId ? [pane.documentId] : []))
  if (layout === 'single') {
    const chosen = active?.documentId ? active : selected.find((pane) => pane.documentId)
    if (!chosen?.documentId) return { view, displaced: [] }
    return {
      view: { id: view.id, kind: 'single', pane: { id: chosen.id, documentId: chosen.documentId } },
      displaced: panes.flatMap((pane) =>
        pane.id !== chosen.id && pane.documentId ? [pane.documentId] : []
      )
    }
  }
  while (selected.length < count) selected.push({ id: createPaneId(), documentId: null })
  return {
    view: {
      id: view.id,
      kind: 'split',
      layout,
      panes: selected,
      activePaneId:
        active && selected.some((pane) => pane.id === active.id) ? active.id : selected[0].id
    },
    displaced
  }
}

/** Assigning an already visible document focuses its pane instead of duplicating it. */
export function assignDocumentToPane(
  view: Extract<ViewGroup, { kind: 'split' }>,
  paneId: string,
  documentId: string
): { view: Extract<ViewGroup, { kind: 'split' }>; displaced: string | null } {
  const existing = view.panes.find((pane) => pane.documentId === documentId)
  if (existing) return { view: { ...view, activePaneId: existing.id }, displaced: null }
  const target = view.panes.find((pane) => pane.id === paneId)
  if (!target) return { view, displaced: null }
  return {
    view: {
      ...view,
      activePaneId: paneId,
      panes: view.panes.map((pane) => (pane.id === paneId ? { ...pane, documentId } : pane))
    },
    displaced: target.documentId
  }
}

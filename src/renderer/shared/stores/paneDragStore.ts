import { create } from 'zustand'

export const PANE_DRAG_TYPE = 'application/x-maek-pane-composition'
export type PaneDragSource =
  | { kind: 'pane'; paneId: string; documentId: string; name: string }
  | { kind: 'files'; ids: string[]; name: string }
  /** A tab bar drag. Only a single tab carries `single`; splits and groups only reorder. */
  | { kind: 'view'; name: string; single?: { viewId: string; documentId: string } }

export const usePaneDragStore = create<{
  session: { token: string; source: PaneDragSource; newPaneId: string } | null
  applying: boolean
  /** The single tab that the current hover would move out of the tab bar. */
  leavingViewId: string | null
}>(() => ({ session: null, applying: false, leavingViewId: null }))

/** Explorer drags keep their own preview; group and split tab drags only reorder the bar. */
export function ownsDragCard(source: PaneDragSource): boolean {
  return source.kind === 'pane' || (source.kind === 'view' && !!source.single)
}
let emptyImage: HTMLElement | null = null
function emptyDragImage(): HTMLElement {
  if (!emptyImage?.isConnected) {
    emptyImage = document.createElement('div')
    emptyImage.setAttribute('aria-hidden', 'true')
    emptyImage.style.cssText = 'position:fixed;top:-10px;left:-10px;width:1px;height:1px;opacity:0'
    document.body.append(emptyImage)
  }
  return emptyImage
}

export function beginPaneDrag(data: DataTransfer, source: PaneDragSource): string | null {
  if (usePaneDragStore.getState().applying) return null
  const token = crypto.randomUUID()
  data.setData(PANE_DRAG_TYPE, token)
  // Pane and tab drags show the drop layer's cursor card instead of the native ghost.
  if (ownsDragCard(source)) data.setDragImage(emptyDragImage(), 0, 0)
  data.effectAllowed =
    source.kind === 'files' || (source.kind === 'view' && source.single) ? 'copyMove' : 'move'
  // One ID per drag, so the hover preview and the applied split name the same new pane.
  usePaneDragStore.setState({
    session: { token, source, newPaneId: `pane-${crypto.randomUUID()}` },
    leavingViewId: null
  })
  return token
}
export function endPaneDrag(token?: string | null, force = false): void {
  const current = usePaneDragStore.getState()
  if (token !== undefined && token !== current.session?.token) return
  if (!current.applying || force) usePaneDragStore.setState({ session: null, leavingViewId: null })
}
export function isPaneDrag(data: DataTransfer, requireToken = false): boolean {
  const session = usePaneDragStore.getState().session
  return (
    !!session &&
    data.types.includes(PANE_DRAG_TYPE) &&
    (!requireToken || data.getData(PANE_DRAG_TYPE) === session.token)
  )
}

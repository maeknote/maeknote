import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
  type DragEvent
} from 'react'
import { createPortal } from 'react-dom'
import {
  endPaneDrag,
  isPaneDrag,
  ownsDragCard,
  PANE_DRAG_TYPE,
  usePaneDragStore
} from '@renderer/shared/stores/paneDragStore'
import { useToast } from '@renderer/shared/components'
import { useWorkspaceStore } from '@renderer/features/explorer'
import { useTabStore } from '../stores/tabStore'
import { applyPaneDrop, paneDropFile } from '../services/paneDropService'
import {
  paneDropViewKey,
  paneDropZone,
  resolvePaneDrop,
  type PaneDropEdge,
  type PaneDropIntent,
  type PaneDropZone
} from '../utils/paneDrop'
import './pane-drop.css'

type Placement = { id: string; left: number; top: number; width: number; height: number }
type Hover = { id: string; x: number; y: number; zone: PaneDropZone }

const EDGE_WORD: Record<PaneDropEdge, string> = {
  left: 'left',
  right: 'right',
  top: 'up',
  bottom: 'down'
}
/** The cursor card sits below-right of the pointer, flipping before the window edge. */
const CARD_OFFSET = { x: 14, y: 18 }

/** The half of the target a new pane would take, as an inset of the target box. */
function edgeInset(edge: PaneDropEdge | null): CSSProperties {
  switch (edge) {
    case 'left':
      return { inset: '0 50% 0 0' }
    case 'right':
      return { inset: '0 0 0 50%' }
    case 'top':
      return { inset: '0 0 50% 0' }
    case 'bottom':
      return { inset: '50% 0 0 0' }
    default:
      return { inset: 0 }
  }
}

function placeCard(card: HTMLElement | null, point: { x: number; y: number }): void {
  if (!card) return
  const width = card.offsetWidth
  const height = card.offsetHeight
  const x =
    point.x + CARD_OFFSET.x + width > window.innerWidth - 8
      ? point.x - CARD_OFFSET.x - width
      : point.x + CARD_OFFSET.x
  const y =
    point.y + CARD_OFFSET.y + height > window.innerHeight - 8
      ? point.y - CARD_OFFSET.y - height
      : point.y + CARD_OFFSET.y
  card.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`
}

function label(drop: PaneDropIntent): string {
  switch (drop.kind) {
    case 'invalid':
      return drop.reason
    case 'same':
      return 'Already here'
    case 'focus':
      return 'Focus existing pane'
    case 'open':
      return 'Open here'
    case 'replace':
      return 'Replace note'
    case 'move':
      return 'Move here'
    case 'swap':
      return 'Swap panes'
    case 'split':
      return `Split ${EDGE_WORD[drop.edge]}`
    case 'relocate':
      return `Move ${EDGE_WORD[drop.edge]}`
  }
}

export function PaneDropLayer(): ReactElement {
  const session = usePaneDragStore((state) => state.session)
  const view = useTabStore((state) =>
    state.viewGroups.find((item) => item.id === state.activeViewGroupId)
  )
  const views = useTabStore((state) => state.viewGroups)
  const tabs = useTabStore((state) => state.tabs)
  const workspaceFiles = useWorkspaceStore((state) => state.rawFiles)
  const workspace = useWorkspaceStore((state) => state.rootPath)
  const [hover, setHover] = useState<Hover | null>(null)
  const [copy, setCopy] = useState(false)
  const [geometry, setGeometry] = useState<{ token: string; placements: Placement[] } | null>(null)
  const placements = geometry?.token === session?.token ? (geometry?.placements ?? []) : []
  const [pending, setPending] = useState(false)
  const [slow, setSlow] = useState(false)
  const [completed, setCompleted] = useState(false)
  const [success, setSuccess] = useState<Placement | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const busy = useRef(false)
  const { showToast } = useToast()
  const source = session?.source
  const single = source?.kind === 'view' ? source.single : undefined
  const pointerFor = (location: Hover, alt: boolean) => ({
    zone: location.zone,
    copy: alt,
    newPaneId: session?.newPaneId ?? ''
  })
  const intent =
    view && source && hover
      ? resolvePaneDrop(view, source, hover.id, paneDropFile(source), pointerFor(hover, copy))
      : null
  const origin = useRef<{
    session: typeof session
    view: typeof view
    workspace: typeof workspace
  } | null>(null)
  const focusOrigin = useRef<HTMLElement | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const lastPoint = useRef<{ x: number; y: number } | null>(null)
  const [pointerInside, setPointerInside] = useState(false)

  // The tab bar dims the single tab that this drop would take out of the bar.
  const leavingViewId =
    intent &&
    (intent.kind === 'open' || intent.kind === 'replace' || intent.kind === 'split') &&
    intent.fromViewId &&
    !intent.copy
      ? intent.fromViewId
      : null
  useEffect(() => {
    if (usePaneDragStore.getState().leavingViewId !== leavingViewId)
      usePaneDragStore.setState({ leavingViewId })
  }, [leavingViewId])

  useEffect(() => {
    if (!session) {
      setHover(null)
      setCopy(false)
      origin.current = null
      return
    }
    if (origin.current?.session !== session) {
      origin.current = { session, view, workspace }
      focusOrigin.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null
    }
    const from = single && views.find((item) => item.id === single.viewId)
    if (
      paneDropViewKey(origin.current.view) !== paneDropViewKey(view) ||
      origin.current.workspace !== workspace ||
      (single &&
        (!from || from.panes.length !== 1 || from.panes[0].activeTabId !== single.documentId)) ||
      (source?.kind === 'pane' && !tabs.some((tab) => tab.id === source.documentId)) ||
      (source?.kind === 'files' &&
        source.ids.some((id) => !workspaceFiles.some((file) => file.id === id)))
    )
      endPaneDrag(session.token, true)
  }, [session, view, views, workspace, tabs, source, single, workspaceFiles])

  // The card follows the pointer anywhere in the window; moved directly, without renders.
  useEffect(() => {
    if (!session) {
      setPointerInside(false)
      return
    }
    const place = (event: globalThis.DragEvent): void => {
      lastPoint.current = { x: event.clientX, y: event.clientY }
      setPointerInside(true)
      placeCard(cardRef.current, lastPoint.current)
    }
    const leave = (event: globalThis.DragEvent): void => {
      if (!event.relatedTarget) setPointerInside(false)
    }
    window.addEventListener('dragover', place, true)
    window.addEventListener('dragenter', place, true)
    document.addEventListener('dragleave', leave, true)
    return () => {
      window.removeEventListener('dragover', place, true)
      window.removeEventListener('dragenter', place, true)
      document.removeEventListener('dragleave', leave, true)
    }
  }, [session])

  useEffect(() => {
    if (!session) return
    const cancel = (): void => {
      if (!busy.current) endPaneDrag()
    }
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || busy.current) return
      event.preventDefault()
      endPaneDrag()
      focusOrigin.current?.focus({ preventScroll: true })
    }
    const finishDrag = (event: globalThis.DragEvent): void => {
      if (event.dataTransfer?.getData(PANE_DRAG_TYPE) === session.token && !busy.current)
        endPaneDrag(session.token)
    }
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', cancel)
    window.addEventListener('dragend', finishDrag)
    return () => {
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('dragend', finishDrag)
    }
  }, [session])

  useEffect(() => {
    if (!session) return
    const root = ref.current?.parentElement
    if (!root) return
    const measure = (): void => {
      const bounds = root.getBoundingClientRect()
      setGeometry({
        token: session.token,
        placements: [...root.querySelectorAll<HTMLElement>('[data-preview-slot]')].map((slot) => {
          const rect = slot.getBoundingClientRect()
          return {
            id: slot.dataset.previewSlot!,
            left: rect.left - bounds.left,
            top: rect.top - bounds.top,
            width: rect.width,
            height: rect.height
          }
        })
      })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    root.querySelectorAll('[data-preview-slot]').forEach((slot) => observer.observe(slot))
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [session, view])

  const locate = (event: DragEvent): Hover | null => {
    const bounds = ref.current?.getBoundingClientRect()
    if (!bounds) return null
    const x = event.clientX - bounds.left,
      y = event.clientY - bounds.top
    const slot = placements.find(
      (item) =>
        x >= item.left &&
        x <= item.left + item.width &&
        y >= item.top &&
        y <= item.top + item.height
    )
    if (!slot) return null
    const zone = paneDropZone(
      slot,
      { x: x - slot.left, y: y - slot.top },
      hover?.id === slot.id ? hover.zone : null
    )
    return { id: slot.id, x, y, zone }
  }
  // Option (Ctrl on Windows) keeps a dragged single tab in the tab bar.
  const copyKey = (event: DragEvent): boolean =>
    navigator.platform.toLowerCase().includes('mac') ? event.altKey : event.ctrlKey
  const onOver = (event: DragEvent): void => {
    if (!isPaneDrag(event.dataTransfer)) return
    const location = locate(event)
    const alt = copyKey(event)
    // Only the hit and its zone are compared; equal states skip the render.
    setHover((current) =>
      current?.id === location?.id && current?.zone === location?.zone ? current : location
    )
    setCopy(alt)
    if (!location || !view || !source) return
    event.preventDefault()
    event.stopPropagation()
    const next = resolvePaneDrop(
      view,
      source,
      location.id,
      paneDropFile(source),
      pointerFor(location, alt)
    )
    event.dataTransfer.dropEffect =
      pending || next.kind === 'invalid' || next.kind === 'same'
        ? 'none'
        : source.kind === 'files' || (single && alt)
          ? 'copy'
          : 'move'
  }
  const onDrop = async (event: DragEvent): Promise<void> => {
    if (!isPaneDrag(event.dataTransfer, true) || !view || !source) return
    event.preventDefault()
    // Explorer owns a backend source; native pane grips and tabs deliberately do not.
    if (source.kind !== 'files') event.stopPropagation()
    const location = locate(event)
    if (!location || busy.current) return
    const pointer = pointerFor(location, copyKey(event))
    const preview = resolvePaneDrop(view, source, location.id, paneDropFile(source), pointer)
    setHover(location)
    busy.current = true
    usePaneDragStore.setState({ applying: true })
    setPending(true)
    const timer = setTimeout(() => setSlow(true), 150)
    const result = await applyPaneDrop({
      view,
      source,
      hoveredId: location.id,
      preview,
      pointer
    })
    clearTimeout(timer)
    setSlow(false)
    setPending(false)
    busy.current = false
    if (result.status === 'failed') showToast(result.message, 'error')
    if (result.status === 'applied') {
      setCompleted(true)
      // Measure after the new layout renders, so the flash marks where the pane landed.
      requestAnimationFrame(() => {
        const root = ref.current
        const slot = document.querySelector<HTMLElement>(
          `[data-preview-slot="${CSS.escape(result.paneId)}"]`
        )
        if (root && slot) {
          const bounds = root.getBoundingClientRect()
          const rect = slot.getBoundingClientRect()
          setSuccess({
            id: result.paneId,
            left: rect.left - bounds.left,
            top: rect.top - bounds.top,
            width: rect.width,
            height: rect.height
          })
        }
        const pane = [...document.querySelectorAll<HTMLElement>('[data-editor-pane]')].find(
          (element) => element.dataset.editorPane === result.paneId
        )
        pane?.focus({ preventScroll: true })
      })
      setTimeout(() => {
        setCompleted(false)
        setSuccess(null)
      }, 400)
    }
    usePaneDragStore.setState({ applying: false })
    endPaneDrag()
  }
  const target = placements.find((item) => item.id === intent?.targetId)
  const originSlot =
    source?.kind === 'pane' ? placements.find((item) => item.id === source.paneId) : undefined
  const name = (id: string): string => {
    const pane = view?.panes.find((item) => item.id === id)
    const tab = tabs.find((item) => item.id === pane?.activeTabId)
    if (!tab) return 'Empty pane'
    return tabs.some((other) => other.id !== tab.id && other.name === tab.name)
      ? `${tab.parentName}/${tab.name}`
      : tab.name
  }
  const file = source ? paneDropFile(source) : undefined
  const singleTab = single && tabs.find((tab) => tab.id === single.documentId)
  const sourceName =
    source?.kind === 'pane'
      ? name(source.paneId)
      : singleTab
        ? tabs.some((other) => other.id !== singleTab.id && other.name === singleTab.name)
          ? `${singleTab.parentName}/${singleTab.name}`
          : singleTab.name
        : file && workspaceFiles.some((item) => item.id !== file.id && item.name === file.name)
          ? `${file.parent?.split('/').pop() ?? ''}/${file.name}`
          : source?.name
  const neutral = intent?.kind === 'invalid' || intent?.kind === 'same'
  const edge: PaneDropEdge | null =
    intent?.kind === 'split' || intent?.kind === 'relocate'
      ? intent.edge
      : intent?.kind === 'invalid'
        ? (intent.edge ?? null)
        : null
  const action = intent
    ? slow
      ? intent.kind === 'split'
        ? 'Splitting…'
        : source?.kind === 'pane'
          ? 'Moving…'
          : 'Opening…'
      : label(intent)
    : ''
  // Over a pane the card names the drop; elsewhere it stands in for the dragged item.
  const ownCard = !!source && ownsDragCard(source)
  const showCard = !!session && pointerInside && (ownCard || !!intent)
  // Place a newly shown or resized card before paint, at the last known pointer.
  useLayoutEffect(() => {
    if (showCard && lastPoint.current) placeCard(cardRef.current, lastPoint.current)
  }, [showCard, action, sourceName])
  return (
    <div ref={ref} className="pane-drop-root" data-pane-drop-active={!!session || undefined}>
      {success && <div className="pane-drop-success" style={success} />}
      {session && (
        <>
          {placements.map((slot) => {
            // Keep the native source header uncovered. A full-area receiver can
            // cancel Chromium's source-image capture even when delayed.
            const header = source?.kind === 'pane' && source.paneId === slot.id ? 32 : 0
            return (
              <div
                key={slot.id}
                className="pane-drop-receiver"
                style={{
                  left: slot.left,
                  top: slot.top + header,
                  width: slot.width,
                  height: Math.max(0, slot.height - header)
                }}
                onDragOver={onOver}
                onDrop={(event) => {
                  void onDrop(event)
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                    setHover(null)
                }}
              />
            )
          })}
          {originSlot && <div className="pane-drop-source" style={originSlot} />}
          {target && intent && (
            <div
              className="pane-drop-target"
              data-edge={edge ?? undefined}
              data-neutral={neutral || undefined}
              style={target}
            >
              <div className="pane-drop-preview" style={edgeInset(edge)} />
              {edge && !neutral && <div key={edge} className="pane-drop-seam" data-edge={edge} />}
            </div>
          )}
        </>
      )}
      {showCard &&
        createPortal(
          <div ref={cardRef} className="pane-drop-card glass-surface" aria-hidden="true">
            <span>{sourceName}</span>
            {intent && <strong data-muted={neutral || undefined}>{action}</strong>}
          </div>,
          document.body
        )}
      <span className="sr-only" role="status" aria-live="polite">
        {intent ? `${sourceName ?? ''}. ${action}` : completed ? 'Pane updated' : ''}
      </span>
    </div>
  )
}

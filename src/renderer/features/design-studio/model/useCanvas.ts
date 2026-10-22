import { useEffect, useRef } from 'react'
import {
  boundedCamera,
  boundedPoint,
  fitCamera,
  INITIAL_CAMERA,
  parseLayout,
  serializeLayout,
  storageKey,
  zoomAt,
  type Bounds,
  type Camera,
  type CanvasMode,
  type Point
} from './canvas'
import type { PreviewItem } from './types'

interface Actions {
  zoom: (factor: number) => void
  fit: () => void
  reset: () => void
  reveal: (id: string) => void
}
interface Gesture {
  kind: 'pan' | 'item' | 'pinch'
  pointerId: number
  last: Point
  start: Point
  moved: boolean
  itemId?: string
  distance?: number
}
const interactive =
  'button, a, input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=button], [role=slider]'

/** The camera owns wrappers only. Gesture frames never update React preview state. */
export function useCanvas(mode: CanvasMode, items: readonly PreviewItem[], active: boolean) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const worldRef = useRef<HTMLDivElement>(null)
  const zoomLabelRef = useRef<HTMLOutputElement>(null)
  const storageNoticeRef = useRef<HTMLOutputElement>(null)
  const actions = useRef<Actions>({
    zoom() {
      return
    },
    fit() {
      return
    },
    reset() {
      return
    },
    reveal() {
      return
    }
  })
  const session = useRef<{
    camera: Camera
    positions: Record<string, Point>
    initialized: boolean
  } | null>(null)
  if (!session.current) {
    let text: string | null = null
    try {
      text = localStorage.getItem(storageKey(mode))
    } catch {
      /* Storage is optional. */
    }
    const saved = parseLayout(
      text,
      mode,
      items.map((item) => item.id)
    )
    session.current = {
      camera: saved.camera ?? { ...INITIAL_CAMERA },
      initialized: !!saved.camera,
      positions: Object.fromEntries(
        items.map((item) => [item.id, saved.positions[item.id] ?? item.position ?? { x: 0, y: 0 }])
      )
    }
  }

  useEffect(() => {
    const viewportElement = viewportRef.current
    const worldElement = worldRef.current
    const state = session.current!
    if (!active || !viewportElement || !worldElement) return
    const viewport: HTMLDivElement = viewportElement
    const world: HTMLDivElement = worldElement
    let frame = 0
    let measureFrame = 0
    let saveTimer: ReturnType<typeof setTimeout> | undefined
    let disposed = false
    let space = false
    let suppressClick = false
    let gesture: Gesture | null = null
    let viewportRect = viewport.getBoundingClientRect()
    const pointers = new Map<number, Point>()
    const dirtyItems = new Set<string>()
    const elements = new Map<string, HTMLElement>()
    const bounds = new Map<string, Bounds>()
    world.querySelectorAll<HTMLElement>('[data-canvas-item]').forEach((element) => {
      if (element.dataset.canvasItem) elements.set(element.dataset.canvasItem, element)
    })

    function save() {
      clearTimeout(saveTimer)
      if (!state.initialized) return
      try {
        localStorage.setItem(storageKey(mode), serializeLayout(mode, state.camera, state.positions))
      } catch {
        if (storageNoticeRef.current)
          storageNoticeRef.current.textContent =
            'Storage is unavailable. Changes will last for this session only.'
      }
    }
    function saveSoon() {
      clearTimeout(saveTimer)
      saveTimer = setTimeout(save, 240)
    }
    function paint() {
      frame = 0
      const { x, y, scale } = state.camera
      world.style.transform = `translate(${x}px, ${y}px) scale(${scale})`
      viewport.dataset.camera = JSON.stringify(state.camera)
      if (zoomLabelRef.current) zoomLabelRef.current.textContent = `${Math.round(scale * 100)}%`
      for (const id of dirtyItems) {
        const point = state.positions[id]
        const element = elements.get(id)
        if (point && element) element.style.transform = `translate(${point.x}px, ${point.y}px)`
      }
      dirtyItems.clear()
      viewport.dataset.ready = 'true'
    }
    function requestPaint() {
      if (!frame) frame = requestAnimationFrame(paint)
    }
    function update(camera: Camera) {
      state.camera = boundedCamera(camera)
      requestPaint()
      saveSoon()
    }
    function moveItem(id: string, delta: Point) {
      const current = state.positions[id]
      if (!current) return
      const point = boundedPoint({
        x: current.x + delta.x,
        y: current.y + delta.y
      })
      state.positions[id] = point
      const old = bounds.get(id)
      if (old) bounds.set(id, { ...old, ...point })
      dirtyItems.add(id)
      requestPaint()
      saveSoon()
    }
    function measure() {
      measureFrame = 0
      if (disposed) return
      viewportRect = viewport.getBoundingClientRect()
      for (const [id, element] of elements) {
        const point =
          mode === 'experiments'
            ? state.positions[id]!
            : { x: element.offsetLeft, y: element.offsetTop }
        bounds.set(id, {
          ...point,
          width: element.offsetWidth,
          height: element.offsetHeight
        })
      }
      if (!state.initialized && viewportRect.width && viewportRect.height) {
        state.initialized = true
        fit()
      }
    }
    function scheduleMeasure() {
      if (!measureFrame) measureFrame = requestAnimationFrame(measure)
    }
    function fit() {
      if (!bounds.size) return
      const all = [...bounds.values()]
      const x = Math.min(...all.map((item) => item.x))
      const y = Math.min(...all.map((item) => item.y))
      update(
        fitCamera(
          {
            x,
            y,
            width: Math.max(...all.map((item) => item.x + item.width)) - x,
            height: Math.max(...all.map((item) => item.y + item.height)) - y
          },
          viewportRect
        )
      )
    }
    const center = () => ({
      x: viewportRect.width / 2,
      y: viewportRect.height / 2
    })
    actions.current = {
      zoom: (factor) => update(zoomAt(state.camera, state.camera.scale * factor, center())),
      fit: () => {
        measure()
        fit()
      },
      reset: () => update({ ...INITIAL_CAMERA }),
      reveal: (id) => {
        const item = bounds.get(id)
        if (item)
          update({
            ...state.camera,
            x: center().x - (item.x + item.width / 2) * state.camera.scale,
            y: center().y - (item.y + item.height / 2) * state.camera.scale
          })
      }
    }
    if (mode === 'experiments') items.forEach((item) => dirtyItems.add(item.id))
    requestPaint()
    scheduleMeasure()
    const observer = new ResizeObserver(scheduleMeasure)
    observer.observe(viewport)
    elements.forEach((element) => observer.observe(element))
    void document.fonts.ready.then(() => {
      if (!disposed) scheduleMeasure()
    })

    const localPoint = (event: { clientX: number; clientY: number }) => ({
      x: event.clientX - viewportRect.left,
      y: event.clientY - viewportRect.top
    })
    const targetElement = (event: Event) => (event.target instanceof Element ? event.target : null)
    const capture = (id: number) => {
      try {
        viewport.setPointerCapture(id)
      } catch {
        /* A browser can cancel a native touch gesture. */
      }
    }
    const release = (id: number) => {
      if (viewport.hasPointerCapture(id)) viewport.releasePointerCapture(id)
    }
    function pair() {
      const [a, b] = [...pointers.values()]
      return a && b
        ? {
            center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
            distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
          }
        : null
    }
    function down(event: PointerEvent) {
      if (!pointers.size && !gesture) suppressClick = false
      const point = localPoint(event)
      if (event.pointerType === 'touch') pointers.set(event.pointerId, point)
      const two = pair()
      if (two) {
        gesture = {
          kind: 'pinch',
          pointerId: event.pointerId,
          last: two.center,
          start: two.center,
          distance: two.distance,
          moved: false
        }
        pointers.forEach((_, id) => capture(id))
        event.preventDefault()
        return
      }
      const target = targetElement(event)
      if (!target || (event.button !== 0 && event.button !== 1)) return
      const explicitPan = event.button === 1 || (space && event.button === 0)
      const handle = target.closest<HTMLElement>('[data-move-id]')
      const empty = !target.closest('[data-canvas-item]')
      if (!explicitPan && !handle && !empty) return
      if (!explicitPan && handle && mode !== 'experiments') return
      gesture = {
        kind: !explicitPan && handle ? 'item' : 'pan',
        pointerId: event.pointerId,
        itemId: handle?.dataset.moveId,
        last: point,
        start: point,
        moved: false
      }
      if (empty) viewport.focus({ preventScroll: true })
      // Handle focus must survive preventDefault on pointerdown.
      else if (handle && !explicitPan) handle.focus({ preventScroll: true })
      capture(event.pointerId)
      event.preventDefault()
    }
    function move(event: PointerEvent) {
      const point = localPoint(event)
      if (pointers.has(event.pointerId)) pointers.set(event.pointerId, point)
      if (!gesture) return
      if (gesture.kind === 'pinch') {
        const two = pair()
        if (!two) return
        const camera = zoomAt(
          state.camera,
          (state.camera.scale * two.distance) / gesture.distance!,
          gesture.last
        )
        update({
          ...camera,
          x: camera.x + two.center.x - gesture.last.x,
          y: camera.y + two.center.y - gesture.last.y
        })
        gesture.last = two.center
        gesture.distance = two.distance
        gesture.moved = true
      } else {
        if (event.pointerId !== gesture.pointerId) return
        if (!gesture.moved && Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y) < 3)
          return
        const delta = {
          x: point.x - gesture.last.x,
          y: point.y - gesture.last.y
        }
        if (gesture.kind === 'item' && gesture.itemId)
          moveItem(gesture.itemId, {
            x: delta.x / state.camera.scale,
            y: delta.y / state.camera.scale
          })
        else
          update({
            ...state.camera,
            x: state.camera.x + delta.x,
            y: state.camera.y + delta.y
          })
        gesture.last = point
        gesture.moved = true
      }
      suppressClick = true
      event.preventDefault()
    }
    function up(event: PointerEvent) {
      pointers.delete(event.pointerId)
      if (gesture && (gesture.pointerId === event.pointerId || gesture.kind === 'pinch')) {
        suppressClick ||= gesture.moved
        const remaining = [...pointers.entries()][0]
        const two = pair()
        gesture =
          two && remaining
            ? {
                kind: 'pinch',
                pointerId: remaining[0],
                last: two.center,
                start: two.center,
                distance: two.distance,
                moved: false
              }
            : remaining
              ? {
                  kind: 'pan',
                  pointerId: remaining[0],
                  last: remaining[1],
                  start: remaining[1],
                  moved: false
                }
              : null
        save()
      }
      release(event.pointerId)
    }
    function cancel() {
      const ids = [...pointers.keys(), ...(gesture ? [gesture.pointerId] : [])]
      gesture = null
      pointers.clear()
      space = false
      ids.forEach(release)
      save()
    }
    function lostCapture(event: PointerEvent) {
      if (pointers.has(event.pointerId) || gesture?.pointerId === event.pointerId) cancel()
    }
    function click(event: MouseEvent) {
      if (suppressClick || event.button === 1) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      const link = targetElement(event)?.closest<HTMLAnchorElement>('a')
      if (link) {
        event.preventDefault()
        const id = link.getAttribute('href')?.replace(/^#/, '')
        if (id && bounds.has(id)) actions.current.reveal(id)
      }
    }
    function canScroll(target: Element | null, dx: number, dy: number) {
      for (let element = target; element && element !== viewport; element = element.parentElement) {
        const style = getComputedStyle(element)
        if (
          Math.abs(dy) >= Math.abs(dx) &&
          /auto|scroll/.test(style.overflowY) &&
          (dy < 0
            ? element.scrollTop > 0
            : element.scrollTop + element.clientHeight < element.scrollHeight - 1)
        )
          return true
        if (
          Math.abs(dx) > Math.abs(dy) &&
          /auto|scroll/.test(style.overflowX) &&
          (dx < 0
            ? element.scrollLeft > 0
            : element.scrollLeft + element.clientWidth < element.scrollWidth - 1)
        )
          return true
      }
      return false
    }
    function wheel(event: WheelEvent) {
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewportRect.height : 1
      const dx = event.deltaX * unit,
        dy = event.deltaY * unit
      if (event.ctrlKey || event.metaKey) {
        update(
          zoomAt(
            state.camera,
            state.camera.scale * Math.exp(-Math.max(-200, Math.min(200, dy)) * 0.003),
            localPoint(event)
          )
        )
      } else {
        if (canScroll(targetElement(event), dx, dy)) return
        update({
          ...state.camera,
          x: state.camera.x - dx,
          y: state.camera.y - dy
        })
      }
      event.preventDefault()
    }
    function keydown(event: KeyboardEvent) {
      const target = targetElement(event)
      const handle = target?.closest<HTMLElement>('[data-move-id]')
      const step = event.shiftKey ? 32 : 8
      const delta: Record<string, Point> = {
        ArrowLeft: { x: -step, y: 0 },
        ArrowRight: { x: step, y: 0 },
        ArrowUp: { x: 0, y: -step },
        ArrowDown: { x: 0, y: step }
      }
      if (handle?.dataset.moveId && delta[event.key] && mode === 'experiments') {
        moveItem(handle.dataset.moveId, delta[event.key]!)
        event.preventDefault()
        return
      }
      if (event.target !== viewport || target?.closest(interactive)) return
      if (event.code === 'Space') {
        space = true
        event.preventDefault()
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === '+' || event.key === '=') actions.current.zoom(1.2)
      else if (event.key === '-') actions.current.zoom(1 / 1.2)
      else if (event.key === '0' || event.key === 'Home') actions.current.fit()
      else if (event.key.toLowerCase() === 'r') actions.current.reset()
      else if (delta[event.key])
        update({
          ...state.camera,
          x: state.camera.x - delta[event.key]!.x * 8,
          y: state.camera.y - delta[event.key]!.y * 8
        })
      else return
      event.preventDefault()
    }
    function keyup(event: KeyboardEvent) {
      if (event.code === 'Space') space = false
    }
    function focus(event: FocusEvent) {
      if (targetElement(event)?.closest(interactive)) space = false
      const target = event.target
      if (!(target instanceof HTMLElement) || target === viewport) return
      const rect = target.getBoundingClientRect()
      const margin = 20
      const dx =
        rect.left < viewportRect.left + margin
          ? viewportRect.left + margin - rect.left
          : rect.right > viewportRect.right - margin
            ? viewportRect.right - margin - rect.right
            : 0
      const dy =
        rect.top < viewportRect.top + margin
          ? viewportRect.top + margin - rect.top
          : rect.bottom > viewportRect.bottom - margin
            ? viewportRect.bottom - margin - rect.bottom
            : 0
      if (dx || dy)
        update({
          ...state.camera,
          x: state.camera.x + dx,
          y: state.camera.y + dy
        })
    }
    function visibility() {
      if (document.hidden) cancel()
    }

    viewport.addEventListener('pointerdown', down, true)
    viewport.addEventListener('pointermove', move)
    viewport.addEventListener('pointerup', up)
    viewport.addEventListener('pointercancel', cancel)
    viewport.addEventListener('lostpointercapture', lostCapture)
    viewport.addEventListener('click', click, true)
    viewport.addEventListener('auxclick', click, true)
    viewport.addEventListener('wheel', wheel, { passive: false })
    viewport.addEventListener('keydown', keydown)
    viewport.addEventListener('focusin', focus)
    window.addEventListener('keyup', keyup)
    window.addEventListener('blur', cancel)
    window.addEventListener('pagehide', save)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      disposed = true
      cancel()
      clearTimeout(saveTimer)
      cancelAnimationFrame(frame)
      cancelAnimationFrame(measureFrame)
      observer.disconnect()
      viewport.removeEventListener('pointerdown', down, true)
      viewport.removeEventListener('pointermove', move)
      viewport.removeEventListener('pointerup', up)
      viewport.removeEventListener('pointercancel', cancel)
      viewport.removeEventListener('lostpointercapture', lostCapture)
      viewport.removeEventListener('click', click, true)
      viewport.removeEventListener('auxclick', click, true)
      viewport.removeEventListener('wheel', wheel)
      viewport.removeEventListener('keydown', keydown)
      viewport.removeEventListener('focusin', focus)
      window.removeEventListener('keyup', keyup)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('pagehide', save)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [active, items, mode])

  return { viewportRef, worldRef, zoomLabelRef, storageNoticeRef, actions }
}

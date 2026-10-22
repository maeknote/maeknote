export type CanvasMode = 'gallery' | 'experiments'
export interface Point {
  x: number
  y: number
}
export interface Camera extends Point {
  scale: number
}
export interface Bounds extends Point {
  width: number
  height: number
}
export interface Layout {
  camera: Camera | null
  positions: Record<string, Point>
}

export const MIN_SCALE = 0.2
export const MAX_SCALE = 2.5
export const INITIAL_CAMERA: Camera = { x: 32, y: 32, scale: 1 }
export const storageKey = (mode: CanvasMode) => `maek:design-studio:${mode}:v1`
const LIMIT = 50_000
export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))
const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

export function boundedPoint(point: Point): Point {
  return {
    x: finite(point.x) ? clamp(point.x, -LIMIT, LIMIT) : 0,
    y: finite(point.y) ? clamp(point.y, -LIMIT, LIMIT) : 0
  }
}

export function boundedCamera(camera: Camera): Camera {
  return {
    ...boundedPoint(camera),
    scale: finite(camera.scale) ? clamp(camera.scale, MIN_SCALE, MAX_SCALE) : 1
  }
}

/** Keep the world point beneath the zoom anchor fixed in viewport coordinates. */
export function zoomAt(camera: Camera, scale: number, anchor: Point): Camera {
  const next = finite(scale) ? clamp(scale, MIN_SCALE, MAX_SCALE) : camera.scale
  const ratio = next / camera.scale
  return boundedCamera({
    x: anchor.x - (anchor.x - camera.x) * ratio,
    y: anchor.y - (anchor.y - camera.y) * ratio,
    scale: next
  })
}

export function fitCamera(bounds: Bounds, viewport: { width: number; height: number }): Camera {
  const scale = clamp(
    Math.min(
      (viewport.width - 64) / Math.max(1, bounds.width),
      (viewport.height - 96) / Math.max(1, bounds.height),
      1
    ),
    MIN_SCALE,
    MAX_SCALE
  )
  return boundedCamera({
    x: (viewport.width - bounds.width * scale) / 2 - bounds.x * scale,
    y: (viewport.height - bounds.height * scale) / 2 - bounds.y * scale,
    scale
  })
}

/** Source owns membership and dimensions. Persisted data can only supply positions. */
export function parseLayout(text: string | null, mode: CanvasMode, ids: readonly string[]): Layout {
  const empty: Layout = { camera: null, positions: {} }
  if (!text || text.length > 32_768) return empty
  try {
    const raw: unknown = JSON.parse(text)
    if (!record(raw) || raw.version !== 1) return empty
    let camera: Camera | null = null
    if (
      record(raw.camera) &&
      finite(raw.camera.x) &&
      finite(raw.camera.y) &&
      finite(raw.camera.scale)
    ) {
      camera = boundedCamera({
        x: raw.camera.x,
        y: raw.camera.y,
        scale: raw.camera.scale
      })
    }
    const positions: Record<string, Point> = {}
    if (
      mode === 'experiments' &&
      record(raw.positions) &&
      Object.keys(raw.positions).length <= 200
    ) {
      for (const id of ids) {
        if (!Object.hasOwn(raw.positions, id)) continue
        const point = raw.positions[id]
        if (record(point) && finite(point.x) && finite(point.y))
          positions[id] = boundedPoint({ x: point.x, y: point.y })
      }
    }
    return { camera, positions }
  } catch {
    return empty
  }
}

export function serializeLayout(
  mode: CanvasMode,
  camera: Camera,
  positions: Record<string, Point>
): string {
  return JSON.stringify({
    version: 1,
    camera: boundedCamera(camera),
    ...(mode === 'experiments' ? { positions } : {})
  })
}

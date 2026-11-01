import { pathKey } from '@shared/pathKey'
import { normalizePath } from '@renderer/lib/pathUtils'
import { bytesToBlobUrl, inferMimeFromPath } from '../preview/utils'

interface ImageSource {
  bytes: ArrayBuffer
  mime: string | null
}

interface ReadyImage {
  url: string
  sourceBytes: number
}

export interface ImageLease {
  ready: Promise<ReadyImage>
  release: () => void
  /** Returns false when this image would exceed the supported decoded size. */
  reportDimensions: (width: number, height: number) => boolean
}

interface ImageResourceLimits {
  concurrentReads: number
  queuedReads: number
  imageBytes: number
  sourceBytes: number
  imagePixels: number
  totalPixels: number
  waitTimeoutMs: number
}

export const NOTE_IMAGE_LIMITS: ImageResourceLimits = {
  concurrentReads: 2,
  queuedReads: 64,
  imageBytes: 16 * 1024 * 1024,
  sourceBytes: 64 * 1024 * 1024,
  imagePixels: 16 * 1024 * 1024,
  totalPixels: 32 * 1024 * 1024,
  waitTimeoutMs: 15_000
}

interface ImageResourceDependencies {
  read: (filePath: string) => Promise<ImageSource>
  createUrl: (bytes: ArrayBuffer, mime: string) => string
  revokeUrl: (url: string) => void
  watchChanges?: (onChanged: (filePath: string) => void) => () => void
}

type ResourceState =
  | { kind: 'queued' }
  | { kind: 'reading' }
  | { kind: 'ready'; image: ReadyImage; pixels: number }
  | { kind: 'failed' }

interface Consumer {
  active: boolean
  onInvalidated: () => void
}

interface Resource {
  key: string
  filePath: string
  state: ResourceState
  consumers: Set<Consumer>
  ready: Promise<ReadyImage>
  resolve: (image: ReadyImage) => void
  reject: (error: unknown) => void
  timer: ReturnType<typeof setTimeout> | null
}

const resourceKey = (filePath: string): string => pathKey(normalizePath(filePath))
const abandoned = (): DOMException => new DOMException('Image preview closed', 'AbortError')

/**
 * One renderer's mounted Markdown images. A Resource object is a generation:
 * invalidation replaces the path's current generation without revoking leases
 * that still refer to the old one. Source bytes are shared only while in use.
 */
export function createImageResources(
  dependencies: ImageResourceDependencies,
  limits: ImageResourceLimits = NOTE_IMAGE_LIMITS
) {
  const current = new Map<string, Resource>()
  const resources = new Set<Resource>()
  const queue: Resource[] = []
  let activeReads = 0
  let consumers = 0
  let sourceBytes = 0
  let pixels = 0
  let offChanges: (() => void) | null = null

  function discard(resource: Resource): void {
    if (!resources.delete(resource)) return
    if (current.get(resource.key) === resource) current.delete(resource.key)
    const queued = queue.indexOf(resource)
    if (queued !== -1) queue.splice(queued, 1)
    if (resource.timer !== null) clearTimeout(resource.timer)
    if (resource.state.kind === 'ready') {
      sourceBytes -= resource.state.image.sourceBytes
      pixels -= resource.state.pixels
      dependencies.revokeUrl(resource.state.image.url)
    }
    resource.reject(abandoned())
  }

  function invalidate(filePath: string): void {
    const key = resourceKey(filePath)
    for (const resource of [...current.values()]) {
      if (resource.key !== key && !resource.key.startsWith(`${key}/`)) continue
      current.delete(resource.key)
      for (const consumer of [...resource.consumers]) {
        if (consumer.active) consumer.onInvalidated()
      }
    }
  }

  function pump(): void {
    while (activeReads < limits.concurrentReads && queue.length > 0) {
      const resource = queue.shift()
      if (!resource || resource.consumers.size === 0) continue
      resource.state = { kind: 'reading' }
      activeReads++
      void dependencies
        .read(resource.filePath)
        .then(({ bytes, mime }) => {
          if (resource.consumers.size === 0 || resource.state.kind !== 'reading') return
          if (bytes.byteLength > limits.imageBytes) {
            throw new Error('Image is too large for the note preview.')
          }
          if (sourceBytes + bytes.byteLength > limits.sourceBytes) {
            throw new Error('Open note images exceed the preview memory limit.')
          }
          const image = {
            url: dependencies.createUrl(bytes, mime ?? inferMimeFromPath(resource.filePath)),
            sourceBytes: bytes.byteLength
          }
          sourceBytes += image.sourceBytes
          resource.state = { kind: 'ready', image, pixels: 0 }
          if (resource.timer !== null) clearTimeout(resource.timer)
          resource.resolve(image)
        })
        .catch((error: unknown) => {
          resource.state = { kind: 'failed' }
          if (resource.timer !== null) clearTimeout(resource.timer)
          if (current.get(resource.key) === resource) current.delete(resource.key)
          resource.reject(error)
        })
        .finally(() => {
          activeReads--
          pump()
        })
    }
  }

  function acquire(filePath: string, onInvalidated: () => void = () => {}): ImageLease {
    const key = resourceKey(filePath)
    let resource = current.get(key)
    if (!resource) {
      if (activeReads >= limits.concurrentReads && queue.length >= limits.queuedReads) {
        const ready = Promise.reject<ReadyImage>(new Error('Too many note images are loading.'))
        void ready.catch(() => {})
        return { ready, release: () => {}, reportDimensions: () => false }
      }
      const { promise: ready, resolve, reject } = Promise.withResolvers<ReadyImage>()
      // A closed pending consumer may no longer await the result.
      void ready.catch(() => {})
      resource = {
        key,
        filePath,
        state: { kind: 'queued' },
        consumers: new Set(),
        ready,
        resolve,
        reject,
        timer: null
      }
      current.set(key, resource)
      resources.add(resource)
      queue.push(resource)
      const pending = resource
      pending.timer = setTimeout(() => {
        if (pending.state.kind !== 'queued' && pending.state.kind !== 'reading') return
        pending.state = { kind: 'failed' }
        if (current.get(key) === pending) current.delete(key)
        const queued = queue.indexOf(pending)
        if (queued !== -1) queue.splice(queued, 1)
        pending.reject(new Error('Image preview timed out.'))
        // A timed-out IPC still owns its physical read slot until it settles.
        pump()
      }, limits.waitTimeoutMs)
    }

    const generation = resource
    const consumer: Consumer = { active: true, onInvalidated }
    generation.consumers.add(consumer)
    consumers++
    if (consumers === 1 && dependencies.watchChanges) {
      offChanges = dependencies.watchChanges(invalidate)
    }
    pump()

    return {
      ready: generation.ready,
      release: () => {
        if (!consumer.active) return
        consumer.active = false
        generation.consumers.delete(consumer)
        consumers--
        if (generation.consumers.size === 0) discard(generation)
        if (consumers === 0) {
          offChanges?.()
          offChanges = null
        }
      },
      reportDimensions: (width, height) => {
        if (!consumer.active || generation.state.kind !== 'ready') return false
        const size = width * height
        if (!Number.isSafeInteger(size) || size <= 0 || size > limits.imagePixels) return false
        const nextPixels = pixels - generation.state.pixels + size
        if (nextPixels > limits.totalPixels) return false
        pixels = nextPixels
        generation.state.pixels = size
        return true
      }
    }
  }

  return {
    acquire,
    invalidate,
    snapshot: () => ({
      consumers,
      generations: resources.size,
      activeReads,
      queuedReads: queue.length,
      sourceBytes,
      decodedPixelBytes: pixels * 4
    })
  }
}

export const noteImageResources = createImageResources({
  read: async (filePath) => {
    const result = await window.api.readPreviewSource(filePath)
    if (!result.success) throw new Error(result.error)
    return { bytes: result.bytes, mime: result.mime }
  },
  createUrl: bytesToBlobUrl,
  revokeUrl: (url) => URL.revokeObjectURL(url),
  watchChanges: (onChanged) => {
    const offContent = window.api.onFileContentChanged(onChanged)
    const offTree = window.api.onFileChanges(({ changes }) => {
      for (const change of changes) {
        const path = change.op === 'add' ? change.node?.id : change.path
        if (path) onChanged(path)
      }
    })
    return () => {
      offContent()
      offTree()
    }
  }
})

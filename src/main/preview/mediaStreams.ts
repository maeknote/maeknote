import { randomUUID } from 'node:crypto'
import { lstat, realpath } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { MEDIA_PROTOCOL } from '../../shared/constants'
import { NOTE_MEDIA_MIME, noteMediaKind } from '../../shared/noteMedia'
import type { MediaStreamInfo } from '../../shared/types'
import { streamFileResponse } from './fileRangeResponse'

interface MediaStream {
  ownerId: number
  path: string
  mime: string
  identity: { dev: number; ino: number }
  controller: AbortController
}

const MAX_OWNER_STREAMS = 64

/**
 * The renderer names a video by any spelling the file system accepts: NFC or
 * NFD Hangul, or a different letter case. `canonicalPath` is the file system's
 * own spelling, so it is the one that must be approved; the requested spelling
 * only has to be allowed as well.
 */
export function authorizeMediaPath(
  check: (path: string) => string,
  requestedPath: string,
  canonicalPath: string
): void {
  check(requestedPath)
  if (check(canonicalPath) !== canonicalPath) {
    throw new Error('The video path changed while opening.')
  }
}
const HEADERS = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }

/** A message the player can show in place of the video. */
export function describeMediaOpenError(error: unknown): string {
  const code = error instanceof Error ? (error as NodeJS.ErrnoException).code : undefined
  if (code === 'ENOENT' || code === 'ENOTDIR') return 'The video file was not found.'
  if (code === 'EACCES' || code === 'EPERM') return 'The video file cannot be read.'
  return error instanceof Error ? error.message : 'Could not open the video.'
}

export class MediaStreams {
  private readonly streams = new Map<string, MediaStream>()

  async open(
    ownerId: number,
    filePath: string,
    authorize: (canonicalPath: string) => void = () => {}
  ): Promise<MediaStreamInfo> {
    const path = await realpath(filePath)
    const extension = extname(path).toLowerCase()
    const mime = NOTE_MEDIA_MIME[extension]
    if (!mime || noteMediaKind(extension) !== 'video') throw new Error('Unsupported video format.')
    const info = await lstat(path)
    if (!info.isFile()) throw new Error('The video is not a regular file.')
    authorize(path)

    const owned = [...this.streams].filter(([, stream]) => stream.ownerId === ownerId)
    if (owned.length >= MAX_OWNER_STREAMS) this.close(ownerId, owned[0][0])

    const token = randomUUID()
    this.streams.set(token, {
      ownerId,
      path,
      mime,
      identity: { dev: info.dev, ino: info.ino },
      controller: new AbortController()
    })
    const url = `${MEDIA_PROTOCOL}://stream/${token}/${encodeURIComponent(basename(path))}`
    return { token, url, mime, size: info.size }
  }

  close(ownerId: number, token: string): void {
    const stream = this.streams.get(token)
    if (stream?.ownerId !== ownerId) return
    this.streams.delete(token)
    stream.controller.abort()
  }

  closeOwner(ownerId: number): void {
    for (const token of this.streams.keys()) this.close(ownerId, token)
  }

  async handle(request: Request): Promise<Response> {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { ...HEADERS, allow: 'GET, HEAD' } })
    }
    const url = new URL(request.url)
    const [, token] = url.pathname.split('/')
    const stream = this.streams.get(token)
    if (url.protocol === `${MEDIA_PROTOCOL}:` && url.host === 'stream' && stream) {
      try {
        return await streamFileResponse(stream.path, request, {
          mimeType: stream.mime,
          headers: HEADERS,
          identity: stream.identity,
          signal: stream.controller.signal
        })
      } catch {
        // The file may have been removed or the view may have closed.
      }
    }
    return new Response(null, { status: 404, headers: HEADERS })
  }
}

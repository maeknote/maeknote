import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { Readable } from 'node:stream'

interface ByteRange {
  start: number
  end: number
}

/**
 * Reads a Range header the way RFC 9110 asks: a header that is not one valid
 * byte range is ignored and the whole file is sent, and a valid range that
 * starts past the end of the file is unsatisfiable (416).
 */
export function resolveByteRange(
  rangeHeader: string | null,
  size: number
): ByteRange | 'whole' | 'unsatisfiable' {
  if (rangeHeader === null) return 'whole'
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim())
  if (!match) return 'whole'

  const [, startRaw, endRaw] = match
  if (!startRaw && !endRaw) return 'whole'

  if (!startRaw) {
    const suffixLength = Number(endRaw)
    if (!Number.isSafeInteger(suffixLength)) return 'whole'
    if (suffixLength === 0 || size === 0) return 'unsatisfiable'
    return { start: Math.max(size - suffixLength, 0), end: size - 1 }
  }

  const start = Number(startRaw)
  const end = endRaw ? Number(endRaw) : Number.MAX_SAFE_INTEGER
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) return 'whole'
  if (start >= size) return 'unsatisfiable'
  return { start, end: Math.min(end, size - 1) }
}

export function parseSingleByteRange(rangeHeader: string | null, size: number): ByteRange | null {
  const range = resolveByteRange(rangeHeader, size)
  return typeof range === 'object' ? range : null
}

interface StreamFileOptions {
  mimeType: string
  headers: Record<string, string>
  identity?: { dev: number; ino: number }
  signal?: AbortSignal
}

export async function streamFileResponse(
  filePath: string,
  request: Request,
  options: StreamFileOptions
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
  }

  const signal = options.signal ? AbortSignal.any([request.signal, options.signal]) : request.signal
  signal.throwIfAborted()

  const file = await open(
    filePath,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  )
  let streaming = false
  try {
    signal.throwIfAborted()
    const info = await file.stat()
    signal.throwIfAborted()
    if (
      !info.isFile() ||
      (options.identity && (info.dev !== options.identity.dev || info.ino !== options.identity.ino))
    ) {
      return new Response(null, { status: 404, headers: options.headers })
    }

    const { size } = info
    const headers = new Headers(options.headers)
    headers.set('content-type', options.mimeType)
    headers.set('accept-ranges', 'bytes')

    const resolved = resolveByteRange(request.headers.get('range'), size)
    if (resolved === 'unsatisfiable') {
      headers.set('content-range', `bytes */${size}`)
      return new Response(null, { status: 416, headers })
    }
    const range = typeof resolved === 'object' ? resolved : null
    if (range) headers.set('content-range', `bytes ${range.start}-${range.end}/${size}`)
    headers.set('content-length', String(range ? range.end - range.start + 1 : size))

    let body: ReadableStream<Uint8Array> | null = null
    if (request.method === 'GET' && size > 0) {
      const stream = file.createReadStream({
        start: range?.start ?? 0,
        end: range?.end ?? size - 1,
        signal
      })
      // Node and the DOM types disagree on the done result of the same web stream.
      body = Readable.toWeb(stream, {
        strategy: { highWaterMark: 64 * 1024, size: (chunk: Uint8Array) => chunk.byteLength }
      }) as unknown as ReadableStream<Uint8Array>
      streaming = true
    }
    return new Response(body, { status: range ? 206 : 200, headers })
  } finally {
    if (!streaming) await file.close()
  }
}

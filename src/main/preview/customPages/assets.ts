// Serves a page's static files (HTML, scripts, images, media with ranges).

import { open, readFile, stat } from 'fs/promises'

interface ByteRange {
  start: number
  end: number
}

export interface AssetOptions {
  mimeType: string
  headers: Record<string, string>
  /** Applied to HTML bodies, e.g. to add the navigation bridge. */
  transformHtml?: (html: string) => string
}

export function parseSingleByteRange(rangeHeader: string | null, size: number): ByteRange | null {
  if (!rangeHeader) return null

  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim())
  if (!match) return null

  const [, startRaw, endRaw] = match
  if (!startRaw && !endRaw) return null

  if (!startRaw) {
    const suffixLength = Number(endRaw)
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return null
    return { start: Math.max(size - suffixLength, 0), end: size - 1 }
  }

  const start = Number(startRaw)
  const end = endRaw ? Number(endRaw) : size - 1
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end < start ||
    start >= size
  ) {
    return null
  }

  return { start, end: Math.min(end, size - 1) }
}

async function readFileRange(filePath: string, range: ByteRange): Promise<Uint8Array> {
  const length = range.end - range.start + 1
  const file = await open(filePath, 'r')
  try {
    const buffer = Buffer.alloc(length)
    await file.read(buffer, 0, length, range.start)
    return new Uint8Array(buffer)
  } finally {
    await file.close()
  }
}

export function bytesToResponseBody(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

export async function serveAssetFile(
  filePath: string,
  request: Request,
  options: AssetOptions
): Promise<Response> {
  const fileStat = await stat(filePath)
  const headers = {
    ...options.headers,
    'content-type': options.mimeType,
    'accept-ranges': 'bytes'
  }
  const isHtml = options.mimeType === 'text/html'

  if (request.method === 'HEAD' && !isHtml) {
    return new Response(null, {
      status: 200,
      headers: { ...headers, 'content-length': String(fileStat.size) }
    })
  }

  if (!isHtml) {
    const requestedRange = parseSingleByteRange(request.headers.get('range'), fileStat.size)
    if (requestedRange) {
      const bytes = await readFileRange(filePath, requestedRange)
      return new Response(bytesToResponseBody(bytes), {
        status: 206,
        headers: {
          ...headers,
          'content-length': String(bytes.byteLength),
          'content-range': `bytes ${requestedRange.start}-${requestedRange.end}/${fileStat.size}`
        }
      })
    }
  }

  const bytes = await readFile(filePath)
  const body =
    isHtml && options.transformHtml
      ? options.transformHtml(bytes.toString('utf-8'))
      : bytesToResponseBody(bytes)
  const contentLength =
    typeof body === 'string' ? Buffer.byteLength(body, 'utf-8') : bytes.byteLength
  return new Response(request.method === 'HEAD' ? null : body, {
    status: 200,
    headers: { ...headers, 'content-length': String(contentLength) }
  })
}

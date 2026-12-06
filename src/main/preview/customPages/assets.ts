import { readFile } from 'node:fs/promises'
import { streamFileResponse } from '../fileRangeResponse'

export interface AssetOptions {
  mimeType: string
  headers: Record<string, string>
  /** Applied to HTML bodies, e.g. to add the navigation bridge. */
  transformHtml?: (html: string) => string
}

export async function serveAssetFile(
  filePath: string,
  request: Request,
  options: AssetOptions
): Promise<Response> {
  if (options.mimeType !== 'text/html') {
    return streamFileResponse(filePath, request, options)
  }

  const bytes = await readFile(filePath)
  const body = options.transformHtml
    ? options.transformHtml(bytes.toString('utf8'))
    : new Uint8Array(bytes)
  return new Response(request.method === 'HEAD' ? null : body, {
    status: 200,
    headers: {
      ...options.headers,
      'content-type': options.mimeType,
      'content-length': String(Buffer.byteLength(body))
    }
  })
}

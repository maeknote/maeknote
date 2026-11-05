import { readFile, stat } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { canonicalPath, pathContains } from './paths'

const MIME: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm'
}

/** Serve only the UI bundle, never a renderer-selected filesystem location. */
export async function appUiResponse(request: Request, bundleRoot: string): Promise<Response> {
  try {
    const url = new URL(request.url)
    if (
      url.protocol !== 'maek-app:' ||
      url.host !== 'ui' ||
      !['GET', 'HEAD'].includes(request.method)
    )
      return new Response(null, { status: 403 })
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
    if (
      parts.some(
        (part) => part === '..' || part.includes('/') || part.includes('\\') || part.includes('\0')
      )
    )
      return new Response(null, { status: 403 })
    const root = canonicalPath(bundleRoot)
    const target = canonicalPath(join(root, ...parts))
    if (!pathContains(root, target) || !(await stat(target)).isFile())
      return new Response(null, { status: 404 })
    const bytes = await readFile(target)
    return new Response(request.method === 'HEAD' ? null : new Uint8Array(bytes), {
      headers: {
        'content-type': MIME[extname(target)] ?? 'application/octet-stream',
        'x-content-type-options': 'nosniff'
      }
    })
  } catch {
    return new Response(null, { status: 404 })
  }
}

import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { CustomPageMountInfo } from '../../../shared/types'
import { CustomPageHost, type MountRequest } from './host'

interface BrowserPage {
  server: Server
  ownerId: number
  mount: CustomPageMountInfo
}
const MAX_REQUEST_BYTES = 48 * 1024 * 1024

/** One loopback port per page: external pages cannot share an origin/storage. */
export class BrowserPageServers {
  private pages = new Map<string, BrowserPage>()
  private opening = new Map<number, number>()
  private epochs = new Map<number, number>()
  constructor(private host: CustomPageHost) {}

  async open(request: MountRequest): Promise<CustomPageMountInfo> {
    const pending = this.opening.get(request.ownerId) ?? 0
    if (
      [...this.pages.values()].filter((page) => page.ownerId === request.ownerId).length +
        pending >=
      8
    )
      throw new Error('Stop an external page before opening another (limit: 8).')
    const epoch = this.epochs.get(request.ownerId) ?? 0
    this.opening.set(request.ownerId, pending + 1)
    try {
      const mount = await this.start(request)
      if ((this.epochs.get(request.ownerId) ?? 0) !== epoch) {
        this.close(request.ownerId, mount.mountId)
        throw new Error('Browser page was closed while opening')
      }
      return mount
    } finally {
      const count = (this.opening.get(request.ownerId) ?? 1) - 1
      if (count) this.opening.set(request.ownerId, count)
      else this.opening.delete(request.ownerId)
    }
  }

  private async start(request: MountRequest): Promise<CustomPageMountInfo> {
    let origin = ''
    let mount: CustomPageMountInfo | null = null
    const server = createServer(async (incoming, outgoing) => {
      try {
        // Exact Host prevents DNS rebinding; no CORS or remote bind is provided.
        if (
          !mount ||
          incoming.headers.host !== new URL(origin).host ||
          (incoming.headers.origin && incoming.headers.origin !== origin) ||
          incoming.headers['sec-fetch-site'] === 'cross-site'
        ) {
          outgoing.writeHead(403)
          outgoing.end('Forbidden')
          return
        }
        const chunks: Buffer[] = []
        let size = 0
        for await (const chunk of incoming) {
          size += chunk.length
          if (size > MAX_REQUEST_BYTES) {
            outgoing.writeHead(413)
            outgoing.end('Request too large')
            return
          }
          chunks.push(Buffer.from(chunk))
        }
        const url = new URL(incoming.url ?? '/', origin)
        if (url.origin !== origin || !url.pathname.startsWith(`/_pages/${mount.mountId}/`)) {
          outgoing.writeHead(404)
          outgoing.end('Page not found')
          return
        }
        const method = incoming.method ?? 'GET'
        if (!['GET', 'HEAD'].includes(method) && incoming.headers.origin !== origin) {
          outgoing.writeHead(403)
          outgoing.end('Saves must come from this page')
          return
        }
        const headers = new Headers()
        for (const [key, value] of Object.entries(incoming.headers))
          if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value)
        const result = await this.host.handle(
          new Request(url, {
            method,
            headers,
            ...(!['GET', 'HEAD'].includes(method) ? { body: Buffer.concat(chunks) } : {})
          })
        )
        outgoing.writeHead(result.status, Object.fromEntries(result.headers))
        if (method === 'HEAD' || !result.body) {
          outgoing.end()
          return
        }
        for await (const chunk of result.body) {
          if (outgoing.destroyed) break
          if (!outgoing.write(chunk))
            await new Promise<void>((resolve) => {
              const resume = (): void => {
                outgoing.off('drain', resume)
                outgoing.off('close', resume)
                resolve()
              }
              outgoing.once('drain', resume)
              outgoing.once('close', resume)
            })
        }
        outgoing.end()
      } catch {
        if (!outgoing.headersSent) outgoing.writeHead(500)
        outgoing.end('Page request failed')
      }
    })
    server.requestTimeout = 120_000
    server.headersTimeout = 15_000
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        server.removeListener('error', reject)
        resolve()
      })
    })
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    try {
      mount = await this.host.mount({ ...request, origin })
      this.pages.set(mount.mountId, { server, ownerId: request.ownerId, mount })
      return mount
    } catch (error) {
      server.close()
      throw error
    }
  }

  close(ownerId: number, mountId: string): void {
    const page = this.pages.get(mountId)
    if (!page || page.ownerId !== ownerId) return
    this.pages.delete(mountId)
    this.host.unmount(ownerId, mountId)
    page.server.closeAllConnections()
    page.server.close()
  }
  closeOwner(ownerId: number): void {
    this.epochs.set(ownerId, (this.epochs.get(ownerId) ?? 0) + 1)
    for (const [id, page] of this.pages) if (page.ownerId === ownerId) this.close(ownerId, id)
  }
  closeAll(): void {
    const owners = new Set([
      ...this.opening.keys(),
      ...[...this.pages.values()].map((page) => page.ownerId)
    ])
    for (const ownerId of owners) this.closeOwner(ownerId)
  }
}

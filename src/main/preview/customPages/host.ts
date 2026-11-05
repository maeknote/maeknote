// HTML page runtime: mounts, the page API under `/_pages/<mount>/…/_api/…`,
// first-save permission and self-save tracking. No Electron imports, so the
// contract tests run it under plain Node.
//
// Design: docs/design-docs/html-page-runtime.md

import { createHash, randomBytes } from 'crypto'
import { readFile, realpath, stat } from 'fs/promises'
import { posix, relative, resolve, sep } from 'path'
import { z } from 'zod'
import type {
  CustomPageGrantEvent,
  CustomPageMode,
  CustomPageMountInfo,
  CustomPagePermissionEvent,
  CustomPageState
} from '../../../shared/types'
import { serveAssetFile } from './assets'
import {
  commitDocuments,
  contentHash,
  documentVersion,
  prepareWrite,
  readDocument,
  type DocumentRef,
  type PreparedWrite
} from './documents'
import { PageError, badRequest, conflict, fsError, pageError } from './errors'
import type { CustomPageGrants } from './grants'
import {
  loadManifestPage,
  readResource,
  resourceRef,
  type ManifestPage,
  type ResolvedResource
} from './manifest'
import type { LinkGraph, LinkGraphQuery, NoteLinks } from '../../backlinks/linkGraph'
import { NoteQueryCache, normalizeFrom, noteQueryInput } from './noteQuery'
import { PAGE_HELPER_SCRIPT } from './pageHelper'
import {
  FREE_PAGE_MAX_BYTES,
  encodePathSegments,
  freePageFormat,
  isHtmlPath,
  isIgnoredPath,
  isInside,
  isManifestName,
  isProtectedPageFile,
  isSafeRelativePath,
  isWithinScope,
  pageScope,
  resolveInWorkspace,
  resolvePagePath,
  toRelativePath,
  workspaceTarget
} from './paths'
import { PermissionRequests } from './permissions'

export const PAGE_PROTOCOL = 'maek-preview'

const API_VERSION = 1
const BACKUP_KEEP = 20
const PAGE_WRITE_HISTORY = 20
const MAX_BODY_BYTES = 48 * 1024 * 1024

export interface CustomPageHostOptions {
  /** Device-local approvals owned by main, shared with the browser transport. */
  grants: CustomPageGrants
  /** How long a save waits for the user to allow it. */
  permissionTimeoutMs?: number
  /** Sends a permission prompt update to the window that shows the page. */
  notifyPermission: (ownerId: number, event: CustomPagePermissionEvent) => void
  /** Tells a window that a page in its workspace was allowed or locked. */
  notifyGrant: (ownerId: number, event: CustomPageGrantEvent) => void
  getMimeType: (filePath: string) => string | null
  /** Extra headers for static page files (the preview CSP). */
  assetHeaders: () => Record<string, string>
  transformHtml?: (html: string) => string
  /** The backlink index, for `_api/links` and `_api/link-graph` (main only). */
  links?: {
    noteLinks: (root: string, path: string) => Promise<NoteLinks>
    graph: (root: string, query: LinkGraphQuery) => Promise<LinkGraph>
  }
  /** Opens a workspace file in the window that shows the page (`_api/open`). */
  openNote?: (ownerId: number, root: string, path: string, mode: 'preview' | 'pin') => void
}

const linkGraphInput = z
  .object({
    from: z.string().max(4096).optional(),
    include: z
      .object({ missing: z.boolean().optional(), files: z.boolean().optional() })
      .strict()
      .optional(),
    limit: z.number().int().min(1).max(10000).optional()
  })
  .strict()

const openNoteInput = z
  .object({
    path: z.string().min(1).max(4096),
    mode: z.enum(['preview', 'pin']).optional()
  })
  .strict()

/** A page may open at most one note per this many ms. */
const OPEN_NOTE_INTERVAL_MS = 300

/** Workspace-relative file path from a page; same rules as `from`, and not empty. */
function notePathInput(value: string | null | undefined): string {
  const path = normalizeFrom(value ?? '')
  if (!path) throw badRequest('A note path is required')
  if (isIgnoredPath(path) || path.split('/').some((segment) => segment.startsWith('.')))
    throw badRequest(`Not a visible workspace file: ${value}`)
  return path
}

export interface MountRequest {
  /** Workspace root, or the file's folder for a file outside any workspace. */
  root: string
  entryPath: string
  ownerId: number
  /** False for files outside a workspace: viewable, never saved. */
  writable: boolean
  /** Internal loopback transport origin; omitted for the app protocol. */
  origin?: string
}

interface PageMount {
  mountId: string
  origin: string
  ownerId: number
  host: string
  root: string
  pageAbsolute: string
  mode: CustomPageMode
  page: string
  scope: string
  writable: boolean
  manifest: ManifestPage | null
  /** Set when the user denied this mount's request; reopening asks again. */
  denied: boolean
  /** Same, for the workspace read request of `_api/query`. */
  readDenied: boolean
  /** Hashes of page HTML versions this mount saved, newest last. */
  pageWrites: string[]
  /** True once the page asked for `_api/page.js`, i.e. it uses the page API helper. */
  helperRequested: boolean
  /** When the page last opened a note (`_api/open`), for the rate guard. */
  lastOpenAt: number
}

interface FreeWrite {
  /** Key of the returned version: the path as the page wrote it. */
  key: string
  path: string
  baseVersion: string | null
  content: unknown
}

interface ResourceWrite {
  resource: string
  baseVersion: string | null
  content: unknown
}

const resourceName = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/)
const baseVersion = z.string().min(1).max(128).nullable()
const writeInput = z.object({ baseVersion, content: z.unknown() })
const transactionInput = z.object({
  writes: z
    .array(
      z
        .object({
          resource: resourceName.optional(),
          path: z.string().min(1).max(4096).optional(),
          baseVersion,
          content: z.unknown()
        })
        .refine(
          (write) => (write.resource === undefined) !== (write.path === undefined),
          'Each write names either a resource or a path'
        )
    )
    .min(1)
    .max(16)
})

/** `p-` + the first 32 hex of sha256(workspace real path + NUL + page path). */
export function pageHost(rootReal: string, page: string): string {
  return 'p-' + createHash('sha256').update(`${rootReal}\0${page}`).digest('hex').slice(0, 32)
}

function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...headers
    }
  })
}

function errorResponse(error: PageError): Response {
  return jsonResponse(error.status, {
    error: error.code,
    message: error.message,
    ...(error.reason ? { reason: error.reason } : {})
  })
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value)
  if (!result.success)
    throw badRequest(
      result.error.issues
        .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
        .join('; ')
    )
  return result.data
}

async function readJsonBody(request: Request): Promise<unknown> {
  const length = Number(request.headers.get('content-length') ?? 0)
  if (length > MAX_BODY_BYTES) throw pageError(413, 'too_large', 'Request body is too large')
  const text = await request.text()
  if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES)
    throw pageError(413, 'too_large', 'Request body is too large')
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    throw badRequest('Request body must be JSON')
  }
}

function documentResponse(
  method: string,
  format: 'json' | 'text',
  bytes: Buffer,
  version: string
): Response {
  // Text is never served as HTML here, so the API cannot render pages.
  return new Response(method === 'HEAD' ? null : new Uint8Array(bytes), {
    status: 200,
    headers: {
      'content-type':
        format === 'json' ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      etag: version
    }
  })
}

/** Decodes URL path segments; an encoded `/` inside a segment is rejected. */
function decodeSegments(pathname: string): string[] {
  return pathname
    .split('/')
    .slice(1)
    .map((segment) => {
      let decoded: string
      try {
        decoded = decodeURIComponent(segment)
      } catch {
        throw badRequest('Invalid page path')
      }
      if (decoded.includes('/') || decoded.includes('\\') || decoded.includes('\0'))
        throw badRequest('Invalid page path')
      return decoded
    })
}

export class CustomPageHost {
  private readonly mounts = new Map<string, PageMount>()
  private readonly permissions: PermissionRequests
  private readonly locks = new Map<string, Promise<unknown>>()
  private readonly notes = new NoteQueryCache()

  constructor(private readonly options: CustomPageHostOptions) {
    this.permissions = new PermissionRequests(
      options.notifyPermission,
      options.permissionTimeoutMs ?? 60_000
    )
  }

  /** Runs `task` after every earlier task for the same workspace. */
  async serial<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(key) ?? Promise.resolve()
    const next = previous.catch(() => {}).then(task)
    this.locks.set(key, next)
    try {
      return await next
    } finally {
      if (this.locks.get(key) === next) this.locks.delete(key)
    }
  }

  // ------------------------------------------------------------------
  // App-side operations (IPC from the renderer)
  // ------------------------------------------------------------------

  async mount(request: MountRequest): Promise<CustomPageMountInfo> {
    const root = await realpath(request.root).catch((error) => {
      throw fsError(error, 'Workspace')
    })
    if (await this.options.grants.containsStoragePath(root))
      throw pageError(403, 'forbidden', 'Pages inside app permission storage cannot be opened')
    const lexicalRoot = resolve(request.root)
    const pageAbsolute = resolve(request.entryPath)
    if (!isInside(lexicalRoot, pageAbsolute) || pageAbsolute === lexicalRoot)
      throw badRequest('The page must be inside the workspace')
    const page = relative(lexicalRoot, pageAbsolute).split(sep).join('/')
    if (!isHtmlPath(page)) throw badRequest('Pages must be HTML files')
    if (!isSafeRelativePath(page)) throw badRequest('Pages inside .maek cannot be opened')
    if (page.split('/').includes('_api'))
      throw badRequest('Pages inside a folder named _api cannot be opened')
    const entryAbsolute = await resolveInWorkspace(root, page)
    const info = await stat(entryAbsolute).catch((error) => {
      throw fsError(error, page)
    })
    if (!info.isFile()) throw badRequest('Not a file')

    const manifest = request.writable ? await loadManifestPage(root, page, entryAbsolute) : null
    const mount: PageMount = {
      mountId: randomBytes(24).toString('base64url'),
      ownerId: request.ownerId,
      host: pageHost(root, page),
      origin: request.origin ?? `${PAGE_PROTOCOL}://${pageHost(root, page)}`,
      root,
      pageAbsolute,
      mode: manifest ? 'manifest' : 'free',
      page,
      scope: pageScope(page),
      writable: request.writable,
      manifest,
      denied: false,
      readDenied: false,
      pageWrites: [],
      helperRequested: false,
      lastOpenAt: 0
    }
    this.mounts.set(mount.mountId, mount)
    return {
      mountId: mount.mountId,
      pageUrl: `${mount.origin}/_pages/${mount.mountId}/${encodePathSegments(page)}`,
      mode: mount.mode,
      page,
      scope: mount.scope,
      granted: await this.isGranted(mount),
      writable: mount.writable,
      pageId: manifest?.manifest.id ?? null,
      title: manifest?.manifest.title ?? null
    }
  }

  unmount(ownerId: number, mountId: string): void {
    const mount = this.mounts.get(mountId)
    if (!mount || mount.ownerId !== ownerId) return
    this.mounts.delete(mountId)
    this.permissions.cancelMount(mountId)
  }

  /** Drops every mount of a closed window. */
  unmountOwner(ownerId: number): void {
    for (const mount of [...this.mounts.values()])
      if (mount.ownerId === ownerId) this.unmount(ownerId, mount.mountId)
  }

  async state(ownerId: number, mountId: string): Promise<CustomPageState> {
    const mount = this.ownedMount(ownerId, mountId)
    return {
      mode: mount.mode,
      page: mount.page,
      scope: mount.scope,
      granted: await this.isGranted(mount),
      writable: mount.writable,
      pending: this.permissions.current(mount.mountId),
      pageApiRequested: mount.helperRequested
    }
  }

  /** Answers a waiting save. Only the window that shows the page can answer. */
  async decide(ownerId: number, requestId: string, allow: boolean): Promise<void> {
    const target = this.permissions.get(requestId)
    if (!target || target.ownerId !== ownerId)
      throw pageError(404, 'not_found', 'This save request has already ended')
    if (allow && target.kind === 'read') {
      await this.serial(target.root, () =>
        this.options.grants.set(target.root, target.page, true, 'reads')
      )
      this.permissions.resolvePage(target.root, target.page, true, 'read')
    } else if (allow) {
      await this.serial(target.root, () => this.options.grants.set(target.root, target.page, true))
      this.emitGrant(target.root, target.page, true, ownerId)
      this.permissions.resolvePage(target.root, target.page, true, 'save')
    } else {
      const mount = this.mounts.get(target.mountId)
      if (mount && target.kind === 'read') mount.readDenied = true
      else if (mount) mount.denied = true
      this.permissions.resolve(requestId, false)
    }
  }

  /** Allows or locks a free page from the toolbar. */
  async setGrant(ownerId: number, mountId: string, granted: boolean): Promise<void> {
    const mount = this.ownedMount(ownerId, mountId)
    if (mount.mode !== 'free' || !mount.writable)
      throw badRequest('Only free pages in a workspace can be allowed to save')
    await this.serial(mount.root, async () => {
      await this.options.grants.set(mount.root, mount.page, granted)
      // Locking a page also takes back its workspace read grant.
      if (!granted) await this.options.grants.set(mount.root, mount.page, false, 'reads')
    })
    this.emitGrant(mount.root, mount.page, granted, ownerId)
    if (granted) {
      for (const other of this.mounts.values())
        if (other.root === mount.root && other.page === mount.page) other.denied = false
      this.permissions.resolvePage(mount.root, mount.page, true, 'save')
    }
  }

  /**
   * Whether the file on disk is a version of an open page that the page saved
   * itself, so its tab can keep running instead of reloading.
   */
  async isSelfSave(ownerId: number, filePath: string): Promise<boolean> {
    const target = resolve(filePath)
    const candidates = [...this.mounts.values()].filter(
      (mount) =>
        mount.ownerId === ownerId && mount.pageAbsolute === target && mount.pageWrites.length
    )
    if (!candidates.length) return false
    const bytes = await readFile(target).catch(() => null)
    if (!bytes) return false
    const hash = contentHash(bytes)
    return candidates.some((mount) => mount.pageWrites.includes(hash))
  }

  /** Keeps grants with their pages after an in-app move or rename. */
  async movePaths(root: string, source: string, destination: string): Promise<void> {
    const rootReal = await realpath(root).catch(() => resolve(root))
    await this.serial(rootReal, () => this.options.grants.move(rootReal, source, destination))
  }

  /** Drops the grants of deleted pages. */
  async removePaths(root: string, paths: string[]): Promise<void> {
    const rootReal = await realpath(root).catch(() => resolve(root))
    await this.serial(rootReal, () => this.options.grants.remove(rootReal, paths))
  }

  close(): void {
    this.permissions.close()
    this.mounts.clear()
    this.notes.clear()
  }

  // ------------------------------------------------------------------
  // Page requests (maek-preview://p-…/_pages/…)
  // ------------------------------------------------------------------

  async handle(request: Request): Promise<Response> {
    try {
      return await this.route(request)
    } catch (error) {
      if (error instanceof PageError) return errorResponse(error)
      console.error('[HTML Page] request error:', error)
      return errorResponse(pageError(500, 'internal', 'The page request failed'))
    }
  }

  private async route(request: Request): Promise<Response> {
    let url: URL
    try {
      url = new URL(request.url)
    } catch {
      throw badRequest('Invalid page URL')
    }
    const [prefix, mountId, ...rest] = decodeSegments(url.pathname)
    if (prefix !== '_pages' || !mountId) throw pageError(404, 'not_found', 'Page not found')
    const mount = this.mounts.get(mountId)
    if (!mount) throw pageError(404, 'mount_not_found', 'Page mount not found')
    // A mount answers only on its own page origin. Otherwise another page
    // could load this mount on its origin and read that origin's storage.
    if (`${url.protocol}//${url.host}` !== mount.origin)
      throw pageError(403, 'forbidden', 'Wrong origin for this page')

    const method = request.method.toUpperCase()
    if (method !== 'GET' && method !== 'HEAD') this.requireSameOrigin(request, mount)

    const apiIndex = rest.indexOf('_api')
    if (apiIndex === -1) {
      if (method !== 'GET' && method !== 'HEAD')
        throw pageError(404, 'not_found', 'Page asset not found')
      return this.serveAsset(mount, rest.join('/'), request)
    }
    const directory = rest.slice(0, apiIndex).join('/')
    if (directory && !isSafeRelativePath(directory)) throw badRequest('Invalid page path')
    return this.handleApi(mount, method, directory, rest.slice(apiIndex + 1), request)
  }

  /**
   * Refuses writes that say they come from another origin. Electron 39 passes
   * neither `Origin` nor `Sec-Fetch-Site` to protocol handlers, so in the app
   * the real guard is that a mount id (192 random bits) is known only to its
   * own page and the app window. This check covers runtimes that do send them.
   */
  private requireSameOrigin(request: Request, mount: PageMount): void {
    const origin = request.headers.get('origin')
    if (origin !== null && origin !== mount.origin)
      throw pageError(403, 'forbidden', 'Saves must come from the page itself')
    const site = request.headers.get('sec-fetch-site')
    if (site !== null && site !== 'same-origin')
      throw pageError(403, 'forbidden', 'Saves must come from the page itself')
  }

  private ownedMount(ownerId: number, mountId: string): PageMount {
    const mount = this.mounts.get(mountId)
    if (!mount || mount.ownerId !== ownerId)
      throw pageError(404, 'mount_not_found', 'Page mount not found')
    return mount
  }

  private async isGranted(mount: PageMount): Promise<boolean> {
    if (!mount.writable) return false
    return mount.mode === 'manifest' || (await this.options.grants.has(mount.root, mount.page))
  }

  private emitGrant(root: string, page: string, granted: boolean, requester: number): void {
    const owners = new Set<number>([requester])
    for (const mount of this.mounts.values()) if (mount.root === root) owners.add(mount.ownerId)
    for (const ownerId of owners) this.options.notifyGrant(ownerId, { root, page, granted })
  }

  /** Remembers saves of the page's own HTML so its tab does not reload. */
  private recordPageWrites(
    mount: PageMount,
    writes: Array<{ relativePath: string; next: Buffer }>
  ): void {
    for (const write of writes) {
      if (write.relativePath !== mount.page) continue
      mount.pageWrites.push(contentHash(write.next))
      if (mount.pageWrites.length > PAGE_WRITE_HISTORY) mount.pageWrites.shift()
    }
  }

  private async freeDocument(
    mount: PageMount,
    directory: string,
    requested: string
  ): Promise<{ target: string; ref: DocumentRef }> {
    const target = resolvePagePath(directory, requested)
    if (!target) throw badRequest(`Invalid file path: ${requested}`)
    if (!isWithinScope(mount.scope, target))
      throw pageError(403, 'out_of_scope', `${requested} is outside the folder this page can edit`)
    if (!isSafeRelativePath(target) || isIgnoredPath(target) || isProtectedPageFile(target))
      throw pageError(403, 'forbidden', `${requested} is managed by Maek`)
    const format = freePageFormat(target)
    if (!format)
      throw pageError(
        415,
        'unsupported_format',
        `${requested}: pages can edit HTML, JSON, CSV, TSV, Markdown, text and YAML files`
      )
    return {
      target,
      ref: {
        label: requested,
        // Rejects a symlink anywhere on the path.
        absolutePath: await workspaceTarget(mount.root, target),
        format,
        maxBytes: FREE_PAGE_MAX_BYTES,
        validate: () => workspaceTarget(mount.root, target)
      }
    }
  }

  private async requireGrant(mount: PageMount, files: string[]): Promise<void> {
    if (await this.options.grants.has(mount.root, mount.page)) return
    const denied = (): PageError =>
      pageError(403, 'permission_denied', 'Saving is not allowed for this page')
    if (mount.denied) throw denied()
    // Waiting for the user happens outside the lock so other saves continue.
    const allowed = await this.permissions.wait(
      {
        kind: 'save',
        mountId: mount.mountId,
        ownerId: mount.ownerId,
        root: mount.root,
        page: mount.page,
        scope: mount.scope
      },
      files
    )
    if (!allowed) throw denied()
  }

  private requireLinks(): NonNullable<CustomPageHostOptions['links']> {
    if (!this.options.links)
      throw pageError(501, 'unsupported', 'Links are not available in this app version')
    return this.options.links
  }

  /** `_api/query` reads note properties across the workspace, so it asks once per page. */
  private async requireReadGrant(mount: PageMount): Promise<void> {
    if (!mount.writable)
      throw pageError(403, 'read_only', 'Pages outside a workspace cannot query notes')
    if (await this.options.grants.has(mount.root, mount.page, 'reads')) return
    const denied = (): PageError =>
      pageError(403, 'permission_denied', 'Reading notes is not allowed for this page')
    if (mount.readDenied) throw denied()
    const allowed = await this.permissions.wait(
      {
        kind: 'read',
        mountId: mount.mountId,
        ownerId: mount.ownerId,
        root: mount.root,
        page: mount.page,
        scope: ''
      },
      []
    )
    if (!allowed) throw denied()
  }

  private requireWritable(mount: PageMount): void {
    if (!mount.writable)
      throw pageError(403, 'read_only', 'Pages outside a workspace cannot save files')
  }

  private async commitFree(
    mount: PageMount,
    directory: string,
    writes: FreeWrite[]
  ): Promise<Response> {
    this.requireWritable(mount)
    const targets = await Promise.all(
      writes.map(async (write) => (await this.freeDocument(mount, directory, write.path)).target)
    )
    if (new Set(targets).size !== targets.length)
      throw badRequest('A transaction cannot write the same file twice')
    await this.requireGrant(mount, targets)
    if (!this.mounts.has(mount.mountId))
      throw pageError(403, 'permission_denied', 'The page was closed')
    return this.serial(mount.root, async () => {
      const prepared: PreparedWrite[] = []
      for (const write of writes) {
        const { target, ref } = await this.freeDocument(mount, directory, write.path)
        prepared.push(
          await prepareWrite(ref, write.baseVersion, write.content, {
            directory: await resolveInWorkspace(
              mount.root,
              `.maek/custom-page-backups/files/${target}`
            ),
            keep: BACKUP_KEEP
          })
        )
      }
      await commitDocuments(prepared)
      this.recordPageWrites(
        mount,
        targets.map((relativePath, index) => ({ relativePath, next: prepared[index].next }))
      )
      return jsonResponse(200, {
        ok: true,
        versions: Object.fromEntries(
          writes.map((write, index) => [write.key, documentVersion(prepared[index].next)])
        )
      })
    })
  }

  private async commitManifest(
    mount: PageMount,
    manifest: ManifestPage,
    writes: ResourceWrite[]
  ): Promise<Response> {
    const names = writes.map((write) => write.resource)
    if (new Set(names).size !== names.length)
      throw badRequest('A transaction cannot write the same resource twice')
    return this.serial(mount.root, async () => {
      const resources: ResolvedResource[] = []
      const prepared: PreparedWrite[] = []
      for (const write of writes) {
        const resource = this.resourceOrThrow(manifest, write.resource)
        if (resource.definition.access !== 'read-write')
          throw pageError(403, 'read_only', `${resource.name} is read-only`)
        await workspaceTarget(mount.root, resource.relativePath)
        // Declared resources exist at mount time; they are never created.
        if (write.baseVersion === null)
          throw conflict('changed', `${resource.name} changed after it was read`)
        prepared.push(
          await prepareWrite(resourceRef(mount.root, resource), write.baseVersion, write.content, {
            directory: await resolveInWorkspace(
              mount.root,
              `.maek/custom-page-backups/${manifest.manifest.id}/${resource.name}`
            ),
            keep: resource.definition.backup.keep
          })
        )
        resources.push(resource)
      }
      await commitDocuments(prepared)
      this.recordPageWrites(
        mount,
        resources.map((resource, index) => ({
          relativePath: resource.relativePath,
          next: prepared[index].next
        }))
      )
      return jsonResponse(200, {
        ok: true,
        versions: Object.fromEntries(
          resources.map((resource, index) => [resource.name, documentVersion(prepared[index].next)])
        )
      })
    })
  }

  private resourceOrThrow(manifest: ManifestPage, name: string): ResolvedResource {
    const resource = manifest.resources.get(parse(resourceName, name))
    if (!resource) throw pageError(404, 'resource_not_found', `Unknown resource: ${name}`)
    return resource
  }

  private async handleApi(
    mount: PageMount,
    method: string,
    directory: string,
    route: string[],
    request: Request
  ): Promise<Response> {
    const [action, ...rest] = route
    const manifest = mount.manifest
    const isRead = method === 'GET' || method === 'HEAD'

    if (action === 'health' && !rest.length && isRead)
      return jsonResponse(200, {
        ok: true,
        apiVersion: API_VERSION,
        mode: mount.mode,
        pageId: manifest?.manifest.id ?? null,
        writable: !mount.writable
          ? false
          : manifest
            ? [...manifest.resources.values()].some(
                (resource) => resource.definition.access === 'read-write'
              )
            : true,
        granted: await this.isGranted(mount),
        readGranted:
          mount.writable && (await this.options.grants.has(mount.root, mount.page, 'reads'))
      })

    if (action === 'query' && !rest.length && method === 'POST') {
      const query = parse(noteQueryInput, (await readJsonBody(request)) ?? {})
      await this.requireReadGrant(mount)
      if (!this.mounts.has(mount.mountId))
        throw pageError(403, 'permission_denied', 'The page was closed')
      return jsonResponse(200, { ok: true, ...(await this.notes.query(mount.root, query)) })
    }

    if (action === 'links' && !rest.length && isRead) {
      const links = this.requireLinks()
      const path = notePathInput(new URL(request.url).searchParams.get('path'))
      await this.requireReadGrant(mount)
      if (!this.mounts.has(mount.mountId))
        throw pageError(403, 'permission_denied', 'The page was closed')
      return jsonResponse(200, { ok: true, ...(await links.noteLinks(mount.root, path)) })
    }

    if (action === 'link-graph' && !rest.length && method === 'POST') {
      const links = this.requireLinks()
      const query = parse(linkGraphInput, (await readJsonBody(request)) ?? {})
      const from = normalizeFrom(query.from)
      await this.requireReadGrant(mount)
      if (!this.mounts.has(mount.mountId))
        throw pageError(403, 'permission_denied', 'The page was closed')
      return jsonResponse(200, { ok: true, ...(await links.graph(mount.root, { ...query, from })) })
    }

    if (action === 'open' && !rest.length && method === 'POST') {
      const openNote = this.options.openNote
      if (!openNote) throw pageError(501, 'unsupported', 'Opening notes is not available here')
      if (!mount.writable)
        throw pageError(403, 'read_only', 'Pages outside a workspace cannot open notes')
      const input = parse(openNoteInput, await readJsonBody(request))
      const path = notePathInput(input.path)
      const absolute = await resolveInWorkspace(mount.root, path)
      const info = await stat(absolute).catch(() => null)
      if (!info?.isFile()) throw pageError(404, 'not_found', `File not found: ${path}`)
      const now = Date.now()
      if (now - mount.lastOpenAt < OPEN_NOTE_INTERVAL_MS)
        throw pageError(429, 'too_many_requests', 'Opening notes too quickly')
      mount.lastOpenAt = now
      openNote(mount.ownerId, mount.root, path, input.mode ?? 'preview')
      return jsonResponse(200, { ok: true })
    }

    if (action === 'page.js' && !rest.length && isRead) {
      mount.helperRequested = true
      return new Response(method === 'HEAD' ? null : PAGE_HELPER_SCRIPT, {
        status: 200,
        headers: {
          'content-type': 'text/javascript; charset=utf-8',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff'
        }
      })
    }

    if (action === 'resources' && rest.length === 1) {
      if (!manifest)
        throw pageError(
          404,
          'resource_not_found',
          'This page has no manifest; use _api/files/<path>'
        )
      const resource = this.resourceOrThrow(manifest, rest[0])
      if (isRead) {
        const result = await readResource(mount.root, resource)
        return documentResponse(method, resource.definition.format, result.bytes, result.version)
      }
      if (method === 'PUT')
        return this.commitManifest(mount, manifest, [
          { resource: resource.name, ...parse(writeInput, await readJsonBody(request)) }
        ])
    }

    if (action === 'files' && rest.length) {
      if (manifest)
        throw pageError(403, 'out_of_scope', 'This page can only use the resources in its manifest')
      const requested = rest.join('/')
      if (isRead) {
        const { ref } = await this.freeDocument(mount, directory, requested)
        const document = await readDocument(ref)
        return documentResponse(method, ref.format, document.bytes, document.version)
      }
      if (method === 'PUT')
        return this.commitFree(mount, directory, [
          { key: requested, path: requested, ...parse(writeInput, await readJsonBody(request)) }
        ])
    }

    if (action === 'transaction' && !rest.length && method === 'POST') {
      const { writes } = parse(transactionInput, await readJsonBody(request))
      if (manifest) {
        if (writes.some((write) => write.resource === undefined))
          throw pageError(
            403,
            'out_of_scope',
            'This page can only use the resources in its manifest'
          )
        return this.commitManifest(
          mount,
          manifest,
          writes.map((write) => ({
            resource: write.resource as string,
            baseVersion: write.baseVersion,
            content: write.content
          }))
        )
      }
      if (writes.some((write) => write.path === undefined))
        throw pageError(
          404,
          'resource_not_found',
          'This page has no manifest; name each file with path'
        )
      return this.commitFree(
        mount,
        directory,
        writes.map((write) => ({
          key: write.path as string,
          path: write.path as string,
          baseVersion: write.baseVersion,
          content: write.content
        }))
      )
    }

    throw pageError(404, 'not_found', 'Unknown page API')
  }

  private async serveAsset(
    mount: PageMount,
    requested: string,
    request: Request
  ): Promise<Response> {
    if (requested && !isSafeRelativePath(requested)) throw badRequest('Invalid page path')
    const normalized = posix.normalize(requested || '.').replace(/\/$/, '')
    const assetPath = normalized === '.' ? '' : normalized
    if (assetPath.startsWith('../')) throw badRequest('Invalid page path')
    if (isManifestName(assetPath)) throw pageError(404, 'not_found', 'Page asset not found')
    const missing = (error: unknown): never => {
      throw fsError(error, requested || '/')
    }

    let absolutePath = await resolveInWorkspace(mount.root, assetPath)
    if ((await stat(absolutePath).catch(missing)).isDirectory())
      absolutePath = await resolveInWorkspace(mount.root, posix.join(assetPath, 'index.html'))
    const real = await realpath(absolutePath).catch(missing)
    if (mount.manifest) {
      if (!isInside(mount.manifest.assetsRootReal, real))
        throw pageError(403, 'forbidden', 'Page asset is outside assetsRoot')
    }
    // A symlink inside the workspace must not expose .maek or a manifest.
    const realRelative = toRelativePath(mount.root, real)
    if (!isSafeRelativePath(realRelative) || isManifestName(realRelative))
      throw pageError(404, 'not_found', 'Page asset not found')

    const info = await stat(absolutePath).catch(missing)
    if (!info.isFile()) throw badRequest('Not a regular file')
    return serveAssetFile(absolutePath, request, {
      mimeType: this.options.getMimeType(absolutePath) ?? 'application/octet-stream',
      headers: {
        ...this.options.assetHeaders(),
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer'
      },
      transformHtml: mount.origin.startsWith(`${PAGE_PROTOCOL}:`)
        ? this.options.transformHtml
        : undefined
    })
  }
}

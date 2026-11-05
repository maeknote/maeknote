// Device-local approvals. Only main supplies the app data directory; workspace
// grant files are never imported as evidence of a user's permission decision.

import { createHash, randomUUID } from 'crypto'
import { mkdir, readFile, realpath, rename, unlink, writeFile } from 'fs/promises'
import { join, resolve } from 'path'
import { z } from 'zod'
import { isInside, realpathAllowingMissing } from './paths'

const grantMap = z.record(
  z.string(),
  z.object({ grantedAt: z.number().int().nonnegative() }).strict()
)
const grantsDocument = z
  .object({
    version: z.literal(2),
    root: z.string(),
    pages: grantMap,
    reads: grantMap
  })
  .strict()

type GrantsDocument = z.infer<typeof grantsDocument>
type GrantKind = 'pages' | 'reads'

const empty = (root: string): GrantsDocument => ({ version: 2, root, pages: {}, reads: {} })
const isAffected = (key: string, source: string): boolean =>
  key === source || key.startsWith(source + '/')

/** One document per canonical workspace, shared by all page transports. */
export class CustomPageGrants {
  private readonly metadataDirectory: string
  private readonly directory: string
  private readonly locks = new Map<string, Promise<void>>()

  constructor(appDataDirectory: string) {
    // Reserved path components also protect this store when an ancestor of
    // userData is opened as a workspace. Mounting inside it is denied below.
    this.metadataDirectory = resolve(appDataDirectory, '.maek')
    this.directory = join(this.metadataDirectory, 'custom-page-grants')
  }

  async containsStoragePath(absolutePath: string): Promise<boolean> {
    const storage = await realpathAllowingMissing(this.metadataDirectory)
    return isInside(storage, absolutePath)
  }

  private filePath(root: string): string {
    const key = createHash('sha256').update(root).digest('hex')
    return join(this.directory, `${key}.json`)
  }

  private async read(root: string): Promise<GrantsDocument> {
    try {
      const value: unknown = JSON.parse(await readFile(this.filePath(root), 'utf8'))
      const parsed = grantsDocument.safeParse(value)
      return parsed.success && parsed.data.root === root ? parsed.data : empty(root)
    } catch {
      // Missing, unreadable or corrupt app records grant nothing.
      return empty(root)
    }
  }

  private async write(root: string, document: GrantsDocument): Promise<void> {
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    const target = this.filePath(root)
    const temporary = `${target}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, JSON.stringify(document, null, 2) + '\n', {
        flag: 'wx',
        mode: 0o600
      })
      await rename(temporary, target)
    } catch (error) {
      await unlink(temporary).catch(() => {})
      throw error
    }
  }

  private async update(root: string, change: (document: GrantsDocument) => boolean): Promise<void> {
    const canonicalRoot = await realpath(root)
    const previous = this.locks.get(canonicalRoot) ?? Promise.resolve()
    const next = previous
      .catch(() => {})
      .then(async () => {
        const document = await this.read(canonicalRoot)
        if (change(document)) await this.write(canonicalRoot, document)
      })
    this.locks.set(canonicalRoot, next)
    try {
      await next
    } finally {
      if (this.locks.get(canonicalRoot) === next) this.locks.delete(canonicalRoot)
    }
  }

  async has(root: string, page: string, kind: GrantKind = 'pages'): Promise<boolean> {
    const canonicalRoot = await realpath(root)
    await this.locks.get(canonicalRoot)?.catch(() => {})
    return Object.hasOwn((await this.read(canonicalRoot))[kind], page)
  }

  async set(
    root: string,
    page: string,
    granted: boolean,
    kind: GrantKind = 'pages'
  ): Promise<void> {
    await this.update(root, (document) => {
      const grants = document[kind]
      if (granted === Object.hasOwn(grants, page)) return false
      if (granted) grants[page] = { grantedAt: Date.now() }
      else delete grants[page]
      return true
    })
  }

  /** In-app moves preserve approval; normal edits do not require reapproval. */
  async move(root: string, source: string, destination: string): Promise<void> {
    if (source === destination) return
    await this.update(root, (document) => {
      let changed = false
      for (const kind of ['pages', 'reads'] as const) {
        const grants = document[kind]
        const moved = Object.keys(grants).filter((key) => isAffected(key, source))
        const next = Object.fromEntries(
          Object.entries(grants).filter(([key]) => !isAffected(key, source))
        )
        for (const key of moved) next[destination + key.slice(source.length)] = grants[key]
        document[kind] = next
        changed ||= moved.length > 0
      }
      return changed
    })
  }

  async remove(root: string, paths: string[]): Promise<void> {
    await this.update(root, (document) => {
      let changed = false
      for (const kind of ['pages', 'reads'] as const) {
        for (const key of Object.keys(document[kind])) {
          if (!paths.some((removed) => isAffected(key, removed))) continue
          delete document[kind][key]
          changed = true
        }
      }
      return changed
    })
  }
}

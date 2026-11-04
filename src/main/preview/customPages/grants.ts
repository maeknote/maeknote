// Pages the user allowed to save, and pages allowed to read note properties
// across the workspace (`_api/query`), in `.maek/custom-page-grants.json`.
// The web version reads and writes the same file.

import { randomUUID } from 'crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'fs/promises'
import { join } from 'path'

const GRANTS_FILE = 'custom-page-grants.json'

interface GrantsDocument {
  version: 1
  /** Save grants, keyed by the page HTML's workspace-relative path. */
  pages: Record<string, { grantedAt: number }>
  /** Read grants for `_api/query`, same keys. Optional for files written before it existed. */
  reads?: Record<string, { grantedAt: number }>
}

type GrantKind = 'pages' | 'reads'

const empty = (): GrantsDocument => ({ version: 1, pages: {}, reads: {} })

const isRecordMap = (value: unknown): value is Record<string, { grantedAt: number }> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const isAffected = (key: string, source: string): boolean =>
  key === source || key.startsWith(source + '/')

function grantsPath(root: string): string {
  return join(root, '.maek', GRANTS_FILE)
}

async function readGrants(root: string): Promise<GrantsDocument> {
  try {
    const parsed = JSON.parse(await readFile(grantsPath(root), 'utf8')) as Partial<GrantsDocument>
    if (!isRecordMap(parsed?.pages)) return empty()
    return { version: 1, pages: parsed.pages, reads: isRecordMap(parsed.reads) ? parsed.reads : {} }
  } catch {
    // A missing or unreadable file grants nothing.
    return empty()
  }
}

async function writeGrants(root: string, document: GrantsDocument): Promise<void> {
  const target = grantsPath(root)
  await mkdir(join(root, '.maek'), { recursive: true })
  const temporary = `${target}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, JSON.stringify(document, null, 2) + '\n', 'utf8')
    await rename(temporary, target)
  } catch (error) {
    await unlink(temporary).catch(() => {})
    throw error
  }
}

/**
 * A grant follows its page when the page or a parent folder moves, and
 * survives edits to the page content. Callers hold the workspace lock for
 * every write.
 */
export const customPageGrants = {
  async has(root: string, page: string, kind: GrantKind = 'pages'): Promise<boolean> {
    return Object.hasOwn((await readGrants(root))[kind] ?? {}, page)
  },

  async set(
    root: string,
    page: string,
    granted: boolean,
    kind: GrantKind = 'pages'
  ): Promise<void> {
    const document = await readGrants(root)
    const grants = (document[kind] ??= {})
    if (granted === Object.hasOwn(grants, page)) return
    if (granted) grants[page] = { grantedAt: Date.now() }
    else delete grants[page]
    await writeGrants(root, document)
  },

  async move(root: string, source: string, destination: string): Promise<void> {
    if (source === destination) return
    const document = await readGrants(root)
    let changed = false
    for (const kind of ['pages', 'reads'] as const) {
      const grants = document[kind] ?? {}
      const moved = Object.keys(grants).filter((key) => isAffected(key, source))
      if (!moved.length) continue
      const next: Record<string, { grantedAt: number }> = {}
      for (const [key, value] of Object.entries(grants))
        if (!isAffected(key, source)) next[key] = value
      for (const key of moved) next[destination + key.slice(source.length)] = grants[key]
      document[kind] = next
      changed = true
    }
    if (changed) await writeGrants(root, document)
  },

  async remove(root: string, paths: string[]): Promise<void> {
    const document = await readGrants(root)
    let changed = false
    for (const kind of ['pages', 'reads'] as const) {
      const grants = document[kind] ?? {}
      for (const key of Object.keys(grants))
        if (paths.some((removed) => isAffected(key, removed))) {
          delete grants[key]
          changed = true
        }
    }
    if (changed) await writeGrants(root, document)
  }
}

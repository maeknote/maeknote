// Pages the user allowed to save, in `.maek/custom-page-grants.json`.
// The web version reads and writes the same file.

import { randomUUID } from 'crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'fs/promises'
import { join } from 'path'

const GRANTS_FILE = 'custom-page-grants.json'

interface GrantsDocument {
  version: 1
  /** Keyed by the page HTML's workspace-relative path. */
  pages: Record<string, { grantedAt: number }>
}

const empty = (): GrantsDocument => ({ version: 1, pages: {} })

const isAffected = (key: string, source: string): boolean =>
  key === source || key.startsWith(source + '/')

function grantsPath(root: string): string {
  return join(root, '.maek', GRANTS_FILE)
}

async function readGrants(root: string): Promise<GrantsDocument> {
  try {
    const parsed = JSON.parse(await readFile(grantsPath(root), 'utf8')) as Partial<GrantsDocument>
    if (!parsed?.pages || typeof parsed.pages !== 'object' || Array.isArray(parsed.pages))
      return empty()
    return { version: 1, pages: parsed.pages }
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
  async has(root: string, page: string): Promise<boolean> {
    return Object.hasOwn((await readGrants(root)).pages, page)
  },

  async set(root: string, page: string, granted: boolean): Promise<void> {
    const document = await readGrants(root)
    if (granted === Object.hasOwn(document.pages, page)) return
    if (granted) document.pages[page] = { grantedAt: Date.now() }
    else delete document.pages[page]
    await writeGrants(root, document)
  },

  async move(root: string, source: string, destination: string): Promise<void> {
    if (source === destination) return
    const document = await readGrants(root)
    const moved = Object.keys(document.pages).filter((key) => isAffected(key, source))
    if (!moved.length) return
    const pages: GrantsDocument['pages'] = {}
    for (const [key, value] of Object.entries(document.pages))
      if (!isAffected(key, source)) pages[key] = value
    for (const key of moved) pages[destination + key.slice(source.length)] = document.pages[key]
    await writeGrants(root, { version: 1, pages })
  },

  async remove(root: string, paths: string[]): Promise<void> {
    const document = await readGrants(root)
    const keys = Object.keys(document.pages).filter((key) =>
      paths.some((removed) => isAffected(key, removed))
    )
    if (!keys.length) return
    for (const key of keys) delete document.pages[key]
    await writeGrants(root, document)
  }
}

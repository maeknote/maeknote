import type { Dirent } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'

interface Entry {
  fingerprint: string
  entries: Dirent[]
}
const entries = new Map<string, Entry>()
const pending = new Map<string, Promise<Dirent[]>>()
const MAX_DIRECTORIES = 4096
let reads = 0
let hits = 0

async function fingerprint(path: string): Promise<string> {
  const info = await stat(path, { bigint: true })
  return `${info.dev}:${info.ino}:${info.mtimeNs}:${info.ctimeNs}:${info.size}`
}

/** Scanner and database discovery share directory listings, never file bodies. */
export async function readDirectoryIndexed(path: string): Promise<Dirent[]> {
  const existing = pending.get(path)
  if (existing) return existing
  const task = (async () => {
    const before = await fingerprint(path)
    const cached = entries.get(path)
    if (cached?.fingerprint === before) {
      hits++
      entries.delete(path)
      entries.set(path, cached)
      return cached.entries
    }
    const listed = await readdir(path, { withFileTypes: true })
    reads++
    if (before === (await fingerprint(path)))
      entries.set(path, { fingerprint: before, entries: listed })
    else entries.delete(path)
    while (entries.size > MAX_DIRECTORIES) entries.delete(entries.keys().next().value!)
    return listed
  })()
  pending.set(path, task)
  try {
    return await task
  } finally {
    if (pending.get(path) === task) pending.delete(path)
  }
}

export function directoryIndexMetrics(): { reads: number; hits: number; size: number } {
  return { reads, hits, size: entries.size }
}

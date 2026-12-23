import type { Dirent } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'

interface Entry {
  fingerprint: string
  entries: Dirent[]
}
const entries = new Map<string, Entry>()
const pending = new Map<string, Promise<Dirent[]>>()
const MAX_DIRECTORIES = 4096
// Some file systems record times in steps of up to 10 ms. A folder that changes again within the
// step in which it was read looks unchanged, so its listing is kept only once it has settled.
const SETTLE_MS = 20
let reads = 0
let hits = 0

async function inspect(path: string): Promise<{ fingerprint: string; settled: boolean }> {
  const info = await stat(path, { bigint: true })
  return {
    fingerprint: `${info.dev}:${info.ino}:${info.mtimeNs}:${info.ctimeNs}:${info.size}`,
    settled: Date.now() - Number(info.ctimeMs) > SETTLE_MS
  }
}

/** Scanner and database discovery share directory listings, never file bodies. */
export async function readDirectoryIndexed(path: string): Promise<Dirent[]> {
  const existing = pending.get(path)
  if (existing) return existing
  const task = (async () => {
    const { fingerprint, settled } = await inspect(path)
    const cached = entries.get(path)
    if (cached?.fingerprint === fingerprint) {
      hits++
      entries.delete(path)
      entries.set(path, cached)
      return cached.entries
    }
    const listed = await readdir(path, { withFileTypes: true })
    reads++
    if (settled && fingerprint === (await inspect(path)).fingerprint)
      entries.set(path, { fingerprint, entries: listed })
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

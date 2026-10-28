// Exact-case existence check.
//
// macOS volumes (APFS/HFS+) are case-insensitive by default, so
// `existsSync('note.md')` returns true right after an external rename to
// `Note.md`. Several hardening items (case-only rename, orphan tabs, re-checked
// delete events) need to answer "does this exact name exist on disk" rather
// than "does a case-insensitive match exist".
//
// The check lists the parent directory and compares `basename` with `===`,
// which is exact-case on every platform.

import { readdir } from 'node:fs/promises'
import { basename, dirname } from 'node:path'

/**
 * Whether `absPath` exists with exactly this name (case-sensitive on the final
 * segment). Returns false when the parent cannot be read.
 */
export async function existsExactCase(absPath: string): Promise<boolean> {
  const parent = dirname(absPath)
  const name = basename(absPath)
  try {
    const entries = await readdir(parent)
    return entries.includes(name)
  } catch {
    return false
  }
}

export interface ExactCaseProbe {
  /** Exact-case existence of `absPath`, caching parent listings per probe. */
  exists(absPath: string): Promise<boolean>
}

/**
 * A probe with a per-call parent cache, so a batch that checks many siblings
 * only lists each parent once. Used by EventDam flushes, which re-check a
 * whole batch of deletes at a single point in time.
 */
export function createExactCaseProbe(): ExactCaseProbe {
  const parentCache = new Map<string, Set<string> | null>()

  async function listParent(parent: string): Promise<Set<string> | null> {
    if (parentCache.has(parent)) return parentCache.get(parent)!
    let names: Set<string> | null
    try {
      names = new Set(await readdir(parent))
    } catch {
      names = null
    }
    parentCache.set(parent, names)
    return names
  }

  return {
    async exists(absPath: string): Promise<boolean> {
      const names = await listParent(dirname(absPath))
      if (names === null) return false
      return names.has(basename(absPath))
    }
  }
}

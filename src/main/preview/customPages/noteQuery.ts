// Workspace note query for HTML pages (`POST _api/query`).
//
// Deliberately simple: no persistent index and no watcher wiring. A query
// walks the workspace (or the `from` folder), reads only the Markdown files
// whose size or mtime changed since the last query, and keeps the parsed
// frontmatter in memory. Pages that never query cost nothing.
//
// Plan: docs/exec-plans/active/dataview-support.md

import { readFile, stat } from 'fs/promises'
import { join, posix } from 'path'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'
import {
  listWorkspaceMarkdown,
  MarkdownScanLimitError,
  QUERY_SCAN_LIMITS,
  MarkdownScanForbiddenError,
  MarkdownScanMissingError,
  SKIPPED_NOTE_DIRECTORIES
} from '../../fs/markdownWalk'
import { splitMarkdownFile } from '../../../shared/frontmatter'
import { matchesAllWords, searchWords } from '../../../shared/searchWords'
import { pageError } from './errors'
import { workspaceTarget } from './paths'

export const DEFAULT_LIMIT = 500
export const MAX_LIMIT = 5_000
const READ_CONCURRENCY = 8

export interface NoteRecord {
  /** Workspace-relative path with forward slashes. */
  path: string
  /** File name without `.md`. */
  title: string
  /** ISO 8601 modification time. */
  mtime: string
  frontmatter: Record<string, unknown>
}

interface CachedNote {
  stamp: string
  /** null when the note has no frontmatter block (it is not part of results). */
  note: NoteRecord | null
}

// ------------------------------------------------------------------ input

const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()])
const operators = z
  .object({
    eq: scalar,
    ne: scalar,
    in: z.array(scalar).max(1000),
    has: scalar,
    exists: z.boolean(),
    gt: z.union([z.string(), z.number()]),
    gte: z.union([z.string(), z.number()]),
    lt: z.union([z.string(), z.number()]),
    lte: z.union([z.string(), z.number()]),
    startsWith: z.string(),
    contains: z.string(),
    words: z.string()
  })
  .partial()
  .strict()
const condition = z.union([scalar, operators])
const keyName = z.string().min(1).max(200)

export const noteQueryInput = z
  .object({
    from: z.string().max(4096).optional(),
    where: z.record(keyName, condition).optional(),
    sort: z
      .array(z.object({ key: keyName, dir: z.enum(['asc', 'desc']).optional() }).strict())
      .max(8)
      .optional(),
    limit: z.number().int().min(1).max(MAX_LIMIT).optional()
  })
  .strict()

export type NoteQuery = z.infer<typeof noteQueryInput>
type Condition = z.infer<typeof condition>

export interface NoteQueryResult {
  notes: NoteRecord[]
  /** Notes that matched before `limit`. */
  total: number
  /** Notes with frontmatter in the scanned folder, before `where`. */
  scanned: number
  /** Frontmatter keys seen in the scanned notes, most used first: column candidates. */
  keys: Array<{ key: string; count: number }>
}

// ------------------------------------------------------------------ values

/** JSON-safe frontmatter: YAML dates become `YYYY-MM-DD` (or full ISO when timed). */
function toJsonValue(value: unknown): unknown {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null
    const iso = value.toISOString()
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso
  }
  if (Array.isArray(value)) return value.map(toJsonValue)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, inner] of Object.entries(value)) out[key] = toJsonValue(inner)
    return out
  }
  if (typeof value === 'bigint') return Number(value)
  return value
}

export function parseNote(path: string, raw: string, mtimeMs: number): NoteRecord | null {
  const { frontmatterRaw } = splitMarkdownFile(raw)
  if (frontmatterRaw === null) return null
  let data: unknown = {}
  if (frontmatterRaw.trim()) {
    try {
      data = parseYaml(frontmatterRaw)
    } catch {
      data = {}
    }
  }
  const frontmatter =
    data && typeof data === 'object' && !Array.isArray(data)
      ? (toJsonValue(data) as Record<string, unknown>)
      : {}
  return {
    path,
    title: posix.basename(path).replace(/\.md$/i, ''),
    mtime: new Date(mtimeMs).toISOString(),
    frontmatter
  }
}

/** `file.path`, `file.name`, `file.mtime`, `file.folder` address the note itself. */
function fieldOf(note: NoteRecord, key: string): unknown {
  switch (key) {
    case 'file.path':
      return note.path
    case 'file.name':
      return note.title
    case 'file.mtime':
      return note.mtime
    case 'file.folder':
      return posix.dirname(note.path) === '.' ? '' : posix.dirname(note.path)
    default:
      return note.frontmatter[key]
  }
}

const isMissing = (value: unknown): boolean => value === undefined || value === null || value === ''

function compare(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b), undefined, { numeric: true })
}

function equals(value: unknown, expected: unknown): boolean {
  if (Array.isArray(value)) return value.some((item) => equals(item, expected))
  if (value === expected) return true
  // YAML `5` and a page's "5" mean the same thing.
  return (
    value !== null &&
    value !== undefined &&
    expected !== null &&
    typeof value !== 'object' &&
    String(value) === String(expected)
  )
}

function matches(value: unknown, test: Condition): boolean {
  if (test === null || typeof test !== 'object') {
    return test === null ? isMissing(value) : equals(value, test)
  }
  if (test.exists !== undefined && test.exists === isMissing(value)) return false
  if (test.eq !== undefined && !equals(value, test.eq)) return false
  if (test.ne !== undefined && equals(value, test.ne)) return false
  if (test.in !== undefined && !test.in.some((option) => equals(value, option))) return false
  if (test.has !== undefined) {
    if (!Array.isArray(value) || !value.some((item) => equals(item, test.has))) return false
  }
  const ordered = (bound: string | number | undefined, ok: (c: number) => boolean): boolean =>
    bound === undefined ||
    (!isMissing(value) && typeof value !== 'object' && ok(compare(value, bound)))
  if (!ordered(test.gt, (c) => c > 0)) return false
  if (!ordered(test.gte, (c) => c >= 0)) return false
  if (!ordered(test.lt, (c) => c < 0)) return false
  if (!ordered(test.lte, (c) => c <= 0)) return false
  if (
    test.startsWith !== undefined &&
    !(typeof value === 'string' && value.startsWith(test.startsWith))
  )
    return false
  if (test.contains !== undefined) {
    const needle = test.contains.toLowerCase()
    const hit = Array.isArray(value)
      ? value.some((item) => String(item).toLowerCase().includes(needle))
      : !isMissing(value) && String(value).toLowerCase().includes(needle)
    if (!hit) return false
  }
  if (test.words !== undefined) {
    const words = searchWords(test.words)
    if (words.length > 0) {
      if (isMissing(value)) return false
      const texts = Array.isArray(value) ? value.map((item) => String(item)) : [String(value)]
      if (!matchesAllWords(texts, words)) return false
    }
  }
  return true
}

/** Filters, sorts and limits notes. Pure, so tests can call it directly. */
export function runQuery(all: NoteRecord[], query: NoteQuery): NoteQueryResult {
  const counts = new Map<string, number>()
  for (const note of all)
    for (const key of Object.keys(note.frontmatter)) counts.set(key, (counts.get(key) ?? 0) + 1)

  const where = Object.entries(query.where ?? {})
  const matched = all.filter((note) =>
    where.every(([key, test]) => matches(fieldOf(note, key), test))
  )
  const sort = query.sort?.length ? query.sort : [{ key: 'file.path', dir: 'asc' as const }]
  matched.sort((a, b) => {
    for (const { key, dir } of sort) {
      const left = fieldOf(a, key)
      const right = fieldOf(b, key)
      // Notes without the value go last in either direction.
      if (isMissing(left) || isMissing(right)) {
        if (isMissing(left) && isMissing(right)) continue
        return isMissing(left) ? 1 : -1
      }
      const result = compare(left, right)
      if (result !== 0) return dir === 'desc' ? -result : result
    }
    return a.path.localeCompare(b.path)
  })
  return {
    notes: matched.slice(0, query.limit ?? DEFAULT_LIMIT),
    total: matched.length,
    scanned: all.length,
    keys: [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([key, count]) => ({ key, count }))
  }
}

// ------------------------------------------------------------------ scanning

/** Normalizes `from` to a workspace-relative folder ('' = whole workspace) or rejects it. */
export function normalizeFrom(from: string | undefined): string {
  // Only a leading "./" is dropped; "../" must reach the escape check below.
  const value = (from ?? '')
    .trim()
    .replace(/^\.\/+/, '')
    .replace(/\/+$/, '')
  if (!value || value === '.') return ''
  const normalized = posix.normalize(value)
  if (
    normalized.startsWith('/') ||
    normalized === '..' ||
    normalized.startsWith('../') ||
    value.includes('\\') ||
    value.includes('\0') ||
    normalized.split('/').some((segment) => SKIPPED_NOTE_DIRECTORIES.has(segment))
  )
    throw pageError(400, 'bad_request', `Invalid from folder: ${from}`)
  return normalized === '.' ? '' : normalized
}

export class NoteQueryCache {
  private readonly roots = new Map<string, Map<string, CachedNote>>()

  /** Runs one query against the workspace at `root` (a real path). */
  async query(root: string, query: NoteQuery): Promise<NoteQueryResult> {
    const from = normalizeFrom(query.from)
    await workspaceTarget(root, from)
    if (from.split('/').some((part) => part.startsWith('.')))
      throw pageError(403, 'forbidden', 'Hidden folders cannot be queried')
    const files = await this.listMarkdown(root, from)
    const notes = await this.refresh(root, from, files)
    return runQuery(notes, query)
  }

  /** Forgets everything cached for a workspace (tests, workspace close). */
  clear(root?: string): void {
    if (root === undefined) this.roots.clear()
    else this.roots.delete(root)
  }

  private async listMarkdown(root: string, from: string): Promise<string[]> {
    try {
      return await listWorkspaceMarkdown(root, from, QUERY_SCAN_LIMITS)
    } catch (error) {
      if (error instanceof MarkdownScanForbiddenError)
        throw pageError(403, 'forbidden', 'Folder cannot be queried')
      if (error instanceof MarkdownScanMissingError)
        throw pageError(404, 'not_found', `Folder not found: ${from}`)
      if (error instanceof MarkdownScanLimitError)
        throw pageError(413, 'too_large', `${error.message}; pass a narrower from folder`)
      throw error
    }
  }

  private async refresh(root: string, from: string, files: string[]): Promise<NoteRecord[]> {
    let cache = this.roots.get(root)
    if (!cache) {
      cache = new Map()
      this.roots.set(root, cache)
    }
    const current = cache
    const results: Array<NoteRecord | null> = new Array(files.length).fill(null)
    let cursor = 0
    await Promise.all(
      Array.from({ length: Math.min(READ_CONCURRENCY, files.length) }, async () => {
        while (cursor < files.length) {
          const index = cursor++
          const relativePath = files[index]
          const absolutePath = join(root, ...relativePath.split('/'))
          try {
            await workspaceTarget(root, relativePath)
            const info = await stat(absolutePath)
            const stamp = `${info.mtimeMs}:${info.size}`
            const cached = current.get(relativePath)
            if (cached?.stamp === stamp) {
              results[index] = cached.note
              continue
            }
            const note = parseNote(relativePath, await readFile(absolutePath, 'utf8'), info.mtimeMs)
            current.set(relativePath, { stamp, note })
            results[index] = note
          } catch {
            current.delete(relativePath)
          }
        }
      })
    )
    // Drop cache entries for files that disappeared inside the scanned folder.
    const seen = new Set(files)
    const prefix = from ? `${from}/` : ''
    for (const key of current.keys())
      if ((!prefix || key.startsWith(prefix)) && !seen.has(key)) current.delete(key)
    return results.filter((note): note is NoteRecord => note !== null)
  }
}

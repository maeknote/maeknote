// The backlink index: every workspace link written in every note, stored in
// `.maek/database.sqlite` (link_sources, links). Backlinks of B are the rows
// whose target is B, read each time B is shown; nothing is written into notes.
//
// None of these functions queue themselves: callers run them inside
// runDatabaseOperation so they stay ordered with database writes.

import type Database from 'better-sqlite3'
import { createHash } from 'crypto'
import { readFile, stat } from 'fs/promises'
import path from 'path'
import { getExcludeMatcher } from '../fs/excludeMatcher'
import { isSkippedNotePath, listWorkspaceMarkdown, UNLIMITED_SCAN } from '../fs/markdownWalk'
import { extractLinks } from './markdownLinks'

export interface BacklinkSnippet {
  line: number
  text: string
}

export interface BacklinkSource {
  /** Workspace-relative path of the note that links here. */
  sourcePath: string
  snippets: BacklinkSnippet[]
}

/** Workspace-relative index key (forward slashes, NFC), or null outside the workspace. */
export function toIndexPath(workspacePath: string, absolutePath: string): string | null {
  const relative = path.relative(workspacePath, absolutePath).split(path.sep).join('/')
  if (!relative || relative === '..' || relative.startsWith('../') || path.isAbsolute(relative))
    return null
  return relative.normalize('NFC')
}

export function toAbsolutePath(workspacePath: string, indexPath: string): string {
  return path.join(workspacePath, ...indexPath.split('/'))
}

/** Notes the index covers: the same scope as All notes and page.query(). */
export function isIndexedNote(workspacePath: string, absolutePath: string): boolean {
  const relative = toIndexPath(workspacePath, absolutePath)
  if (relative === null || !relative.toLowerCase().endsWith('.md')) return false
  if (isSkippedNotePath(relative)) return false
  return !getExcludeMatcher(workspacePath)(absolutePath, false)
}

function targetsOf(db: Database.Database, sourcePath: string): Set<string> {
  const rows = db
    .prepare('SELECT DISTINCT target_path FROM links WHERE source_path = ?')
    .all(sourcePath) as Array<{ target_path: string }>
  return new Set(rows.map((row) => row.target_path))
}

/**
 * Re-reads one note and replaces its rows. Returns the targets whose
 * backlinks may have changed (old and new targets), empty when nothing did.
 * A note that is gone or out of scope is removed instead.
 */
export async function reindexSource(
  db: Database.Database,
  workspacePath: string,
  absolutePath: string,
  options: { force?: boolean; listed?: boolean } = {}
): Promise<string[]> {
  const sourcePath = toIndexPath(workspacePath, absolutePath)
  if (sourcePath === null) return []
  // `listed`: the path came from `listWorkspaceMarkdown`, which already applied this scope.
  if (!options.listed && !isIndexedNote(workspacePath, absolutePath))
    return removeSource(db, sourcePath)

  let info
  let bytes: Buffer
  try {
    info = await stat(absolutePath)
    if (!info.isFile()) return removeSource(db, sourcePath)
    const known = db
      .prepare('SELECT mtime_ms, size, hash FROM link_sources WHERE path = ?')
      .get(sourcePath) as { mtime_ms: number; size: number; hash: string } | undefined
    const mtimeMs = Math.floor(info.mtimeMs)
    if (!options.force && known && known.mtime_ms === mtimeMs && known.size === info.size) return []
    bytes = await readFile(absolutePath)
    const hash = createHash('sha256').update(bytes).digest('hex')
    if (!options.force && known?.hash === hash) {
      db.prepare('UPDATE link_sources SET mtime_ms = ?, size = ? WHERE path = ?').run(
        mtimeMs,
        info.size,
        sourcePath
      )
      return []
    }
    const links = extractLinks(bytes.toString('utf8'), sourcePath)
    const before = targetsOf(db, sourcePath)
    db.transaction(() => {
      db.prepare('DELETE FROM links WHERE source_path = ?').run(sourcePath)
      const insert = db.prepare(
        'INSERT INTO links (source_path, target_path, line, text, embed) VALUES (?, ?, ?, ?, ?)'
      )
      for (const link of links)
        insert.run(sourcePath, link.target, link.line, link.text, link.embed ? 1 : 0)
      db.prepare(
        `INSERT INTO link_sources (path, mtime_ms, size, hash) VALUES (?, ?, ?, ?)
         ON CONFLICT(path) DO UPDATE SET mtime_ms = excluded.mtime_ms, size = excluded.size, hash = excluded.hash`
      ).run(sourcePath, mtimeMs, info.size, hash)
    })()
    const after = new Set(links.map((link) => link.target))
    return [...new Set([...before, ...after])]
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return removeSource(db, sourcePath)
    throw error
  }
}

/** Drops a note's rows. Returns the targets it linked to. */
export function removeSource(db: Database.Database, sourcePath: string): string[] {
  const before = targetsOf(db, sourcePath)
  const known = db.prepare('SELECT 1 FROM link_sources WHERE path = ?').get(sourcePath)
  if (!known && !before.size) return []
  db.transaction(() => {
    db.prepare('DELETE FROM links WHERE source_path = ?').run(sourcePath)
    db.prepare('DELETE FROM link_sources WHERE path = ?').run(sourcePath)
  })()
  return [...before]
}

/** Hash the index last saw for a note, if any. */
export function indexedHash(db: Database.Database, sourcePath: string): string | null {
  const row = db.prepare('SELECT hash FROM link_sources WHERE path = ?').get(sourcePath) as
    | { hash: string }
    | undefined
  return row?.hash ?? null
}

/** Notes linking to `target` (a file or folder), with the lines that link. Self-links and embeds excluded. */
export function getBacklinks(db: Database.Database, target: string): BacklinkSource[] {
  const rows = db
    .prepare(
      `SELECT source_path, line, text FROM links
       WHERE target_path = ? AND source_path != ? AND embed = 0
       ORDER BY source_path, line`
    )
    .all(target, target) as Array<{ source_path: string; line: number; text: string }>
  const bySource = new Map<string, BacklinkSnippet[]>()
  for (const row of rows) {
    const snippets = bySource.get(row.source_path) ?? []
    if (!snippets.some((snippet) => snippet.line === row.line))
      snippets.push({ line: row.line, text: row.text })
    bySource.set(row.source_path, snippets)
  }
  return [...bySource].map(([sourcePath, snippets]) => ({ sourcePath, snippets }))
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`)
}

/** Notes with a link (or embed) to `target` or to anything inside it when it is a folder. */
export function sourcesLinkingInto(db: Database.Database, target: string): string[] {
  const rows = db
    .prepare(
      `SELECT DISTINCT source_path FROM links
       WHERE target_path = ? OR target_path LIKE ? ESCAPE '\\'`
    )
    .all(target, `${escapeLike(target)}/%`) as Array<{ source_path: string }>
  return rows.map((row) => row.source_path)
}

/** Indexed notes at `folder` or below it (or the note itself). */
export function indexedSourcesUnder(db: Database.Database, folder: string): string[] {
  const rows = db
    .prepare(`SELECT path FROM link_sources WHERE path = ? OR path LIKE ? ESCAPE '\\'`)
    .all(folder, `${escapeLike(folder)}/%`) as Array<{ path: string }>
  return rows.map((row) => row.path)
}

/**
 * Brings the index in line with the disk: re-reads notes whose mtime or size
 * changed and drops notes that are gone. Runs on workspace open; unchanged
 * notes are only stat'ed. Returns changed targets. No note cap: the index is
 * built in the background and queried one note at a time.
 */
export async function reconcileBacklinks(
  db: Database.Database,
  workspacePath: string,
  options: { force?: boolean } = {}
): Promise<{ targets: string[]; sources: number }> {
  const files = await listWorkspaceMarkdown(workspacePath, '', UNLIMITED_SCAN)
  return reconcileListedBacklinks(db, workspacePath, files, options)
}

/** `reconcileBacklinks` over notes already listed by `listWorkspaceMarkdown`. */
async function reconcileListedBacklinks(
  db: Database.Database,
  workspacePath: string,
  files: string[],
  options: { force?: boolean } = {}
): Promise<{ targets: string[]; sources: number }> {
  const seen = new Set<string>()
  const targets = new Set<string>()
  for (const relative of files) {
    seen.add(relative.normalize('NFC'))
    try {
      for (const target of await reindexSource(
        db,
        workspacePath,
        toAbsolutePath(workspacePath, relative),
        { ...options, listed: true }
      ))
        targets.add(target)
    } catch (error) {
      // One unreadable note must not stop the rest.
      console.warn('[backlinks] could not index', relative, error)
    }
  }
  const known = db.prepare('SELECT path FROM link_sources').all() as Array<{ path: string }>
  for (const { path: sourcePath } of known)
    if (!seen.has(sourcePath))
      for (const target of removeSource(db, sourcePath)) targets.add(target)
  return { targets: [...targets], sources: seen.size }
}

/**
 * Drops every row and indexes the workspace again. Lists the notes first, so a
 * listing that fails leaves the existing index in place.
 */
export async function rebuildBacklinks(
  db: Database.Database,
  workspacePath: string
): Promise<{ targets: string[]; sources: number }> {
  const files = await listWorkspaceMarkdown(workspacePath, '', UNLIMITED_SCAN)
  db.transaction(() => {
    db.prepare('DELETE FROM links').run()
    db.prepare('DELETE FROM link_sources').run()
  })()
  return reconcileListedBacklinks(db, workspacePath, files)
}

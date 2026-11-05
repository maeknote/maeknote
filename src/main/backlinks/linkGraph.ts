// Read-only views of the backlink index for HTML pages: one note's links
// (`page.links`) and the link graph of the workspace or a folder
// (`page.linkGraph`). Not queued: callers run these on runDatabaseOperation.

import type Database from 'better-sqlite3'
import { lstat } from 'fs/promises'
import { getExcludeMatcher } from '../fs/excludeMatcher'
import { isSkippedNotePath } from '../fs/markdownWalk'
import { getBacklinks, toAbsolutePath } from './backlinkIndex'

export type LinkNodeKind = 'note' | 'file' | 'folder' | 'missing'

export interface NoteLinks {
  path: string
  outgoing: Array<{ path: string; title: string; kind: LinkNodeKind; lines: number[] }>
  backlinks: Array<{ path: string; title: string; snippets: Array<{ line: number; text: string }> }>
}

export interface LinkGraphQuery {
  /** Folder whose notes are the graph's sources. Default: the whole workspace. */
  from?: string
  include?: { missing?: boolean; files?: boolean }
  /** Most connected nodes kept. Default 2000, at most 10000. */
  limit?: number
}

export interface LinkGraphNode {
  path: string
  title: string
  folder: string
  kind: LinkNodeKind
  outgoing: number
  backlinks: number
}

export interface LinkGraph {
  nodes: LinkGraphNode[]
  edges: Array<{ source: string; target: string; count: number }>
  /** Nodes before limit. */
  total: number
  truncated: boolean
}

export const DEFAULT_GRAPH_LIMIT = 2000
export const MAX_GRAPH_LIMIT = 10000

function titleOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1)
  return name.replace(/\.md$/i, '')
}

function folderOf(path: string): string {
  const slash = path.lastIndexOf('/')
  return slash < 0 ? '' : path.slice(0, slash)
}

/** Kind of a target that is not an indexed note; null when the page must not see it. */
async function targetKind(workspacePath: string, path: string): Promise<LinkNodeKind | null> {
  const absolute = toAbsolutePath(workspacePath, path)
  if (isSkippedNotePath(`${path}/x`)) return null
  try {
    const info = await lstat(absolute)
    if (info.isSymbolicLink()) return null
    if (getExcludeMatcher(workspacePath)(absolute, info.isDirectory())) return null
    return info.isDirectory() ? 'folder' : 'file'
  } catch {
    return 'missing'
  }
}

function indexedNotes(db: Database.Database, from: string): Set<string> {
  const rows = (
    from
      ? db
          .prepare(`SELECT path FROM link_sources WHERE path LIKE ? ESCAPE '\\'`)
          .all(`${from.replace(/[\\%_]/g, (c) => `\\${c}`)}/%`)
      : db.prepare('SELECT path FROM link_sources').all()
  ) as Array<{ path: string }>
  return new Set(rows.map((row) => row.path))
}

function isIndexed(db: Database.Database, path: string): boolean {
  return Boolean(db.prepare('SELECT 1 FROM link_sources WHERE path = ?').get(path))
}

export async function readNoteLinks(
  db: Database.Database,
  workspacePath: string,
  path: string
): Promise<NoteLinks> {
  const rows = db
    .prepare(
      `SELECT target_path, line FROM links
       WHERE source_path = ? AND embed = 0 AND target_path != source_path
       ORDER BY line`
    )
    .all(path) as Array<{ target_path: string; line: number }>
  const lines = new Map<string, number[]>()
  for (const row of rows)
    lines.set(row.target_path, [...(lines.get(row.target_path) ?? []), row.line])

  const outgoing: NoteLinks['outgoing'] = []
  for (const [target, targetLines] of lines) {
    const kind = isIndexed(db, target) ? 'note' : await targetKind(workspacePath, target)
    if (kind) outgoing.push({ path: target, title: titleOf(target), kind, lines: targetLines })
  }
  return {
    path,
    outgoing,
    backlinks: getBacklinks(db, path).map((source) => ({
      path: source.sourcePath,
      title: titleOf(source.sourcePath),
      snippets: source.snippets
    }))
  }
}

export async function readLinkGraph(
  db: Database.Database,
  workspacePath: string,
  query: LinkGraphQuery = {}
): Promise<LinkGraph> {
  const from = query.from ?? ''
  const includeMissing = query.include?.missing ?? true
  const includeFiles = query.include?.files ?? false
  const limit = Math.min(Math.max(query.limit ?? DEFAULT_GRAPH_LIMIT, 1), MAX_GRAPH_LIMIT)

  const notes = indexedNotes(db, from)
  const kinds = new Map<string, LinkNodeKind>()
  for (const note of notes) kinds.set(note, 'note')

  const pairs = db
    .prepare(
      `SELECT source_path, target_path, COUNT(*) AS count FROM links
       WHERE embed = 0 AND target_path != source_path
       GROUP BY source_path, target_path`
    )
    .all() as Array<{ source_path: string; target_path: string; count: number }>

  const edges: LinkGraph['edges'] = []
  for (const pair of pairs) {
    if (!notes.has(pair.source_path)) continue
    let kind = kinds.get(pair.target_path)
    if (kind === undefined) {
      kind = isIndexed(db, pair.target_path)
        ? 'note'
        : ((await targetKind(workspacePath, pair.target_path)) ?? undefined)
      if (kind === undefined) continue
      kinds.set(pair.target_path, kind)
    }
    if (kind === 'missing' && !includeMissing) continue
    if ((kind === 'file' || kind === 'folder') && !includeFiles) continue
    edges.push({ source: pair.source_path, target: pair.target_path, count: pair.count })
  }

  const outgoing = new Map<string, number>()
  const backlinks = new Map<string, number>()
  const present = new Set<string>(notes)
  for (const edge of edges) {
    present.add(edge.target)
    outgoing.set(edge.source, (outgoing.get(edge.source) ?? 0) + 1)
    backlinks.set(edge.target, (backlinks.get(edge.target) ?? 0) + 1)
  }

  let nodes: LinkGraphNode[] = [...present].map((path) => ({
    path,
    title: titleOf(path),
    folder: folderOf(path),
    kind: kinds.get(path) ?? 'note',
    outgoing: outgoing.get(path) ?? 0,
    backlinks: backlinks.get(path) ?? 0
  }))
  const total = nodes.length
  let kept = edges
  if (total > limit) {
    // Keep the most connected nodes; path order breaks ties so results are stable.
    nodes = nodes
      .sort(
        (a, b) =>
          b.outgoing + b.backlinks - (a.outgoing + a.backlinks) || a.path.localeCompare(b.path)
      )
      .slice(0, limit)
    const keep = new Set(nodes.map((node) => node.path))
    kept = edges.filter((edge) => keep.has(edge.source) && keep.has(edge.target))
  }
  nodes.sort((a, b) => a.path.localeCompare(b.path))
  return { nodes, edges: kept, total, truncated: total > limit }
}

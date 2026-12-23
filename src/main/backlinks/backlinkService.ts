// Keeps the backlink index in step with the disk (watcher events, delete grace
// window, move detection) and rewrites links when the app moves a note.

import type Database from 'better-sqlite3'
import { existsSync } from 'fs'
import { readFile, stat } from 'fs/promises'
import { hashBytes, SafeWriteError, writeFileSafely } from '../fs/safeWrite'
import { listWorkspaceMarkdown, UNLIMITED_SCAN } from '../fs/markdownWalk'
import { getDatabaseDb } from '../maek/databaseDb'
import { runDatabaseOperation } from '../maek/databaseQueue'
import {
  getBacklinks,
  indexedHash,
  indexedSourcesUnder,
  isIndexedNote,
  rebuildBacklinks,
  reconcileBacklinks,
  reindexSource,
  removeSource,
  sourcesLinkingInto,
  toAbsolutePath,
  toIndexPath,
  type BacklinkSource
} from './backlinkIndex'
import { rewriteLinks } from './markdownLinks'
import {
  readLinkGraph,
  readNoteLinks,
  type LinkGraph,
  type LinkGraphQuery,
  type NoteLinks
} from './linkGraph'

/** How long a deleted note keeps its rows: an add with the same bytes in this window is a move or a restore. */
export const DELETE_GRACE_MS = 1500

type BacklinksChangedListener = (workspacePath: string, targets: string[]) => void

let changedListener: BacklinksChangedListener = () => {}

/** backlinkHandlers.ts broadcasts these to the windows (backlinks:changed). */
export function setBacklinksChangedListener(listener: BacklinksChangedListener): void {
  changedListener = listener
}

/** Reconcile state of a workspace; `ms` and `sources` come with the end. */
export interface BacklinksReconcileStatus {
  updating: boolean
  ms?: number
  sources?: number
}

type BacklinksStatusListener = (workspacePath: string, status: BacklinksReconcileStatus) => void

let statusListener: BacklinksStatusListener = () => {}

/** main broadcasts these to the windows (backlinks:status) and logs the timing. */
export function setBacklinksStatusListener(listener: BacklinksStatusListener): void {
  statusListener = listener
}

/** Reconciles requested and not yet finished, per workspace. */
const reconciling = new Map<string, number>()

function notify(workspacePath: string, targets: string[]): void {
  if (targets.length) changedListener(workspacePath, [...new Set(targets)])
}

interface PendingRemoval {
  timer: ReturnType<typeof setTimeout>
  hash: string | null
  run: () => Promise<void>
}

const pendingRemovals = new Map<string, Map<string, PendingRemoval>>()

function pendingFor(workspacePath: string): Map<string, PendingRemoval> {
  let pending = pendingRemovals.get(workspacePath)
  if (!pending) pendingRemovals.set(workspacePath, (pending = new Map()))
  return pending
}

/**
 * Watcher hook for one Markdown file. add/change re-read the note; unlink
 * waits DELETE_GRACE_MS before dropping its rows, so an undo, a restore or an
 * atomic save does not flash the backlinks away.
 */
export function handleBacklinkFileEvent(
  workspacePath: string,
  kind: 'add' | 'change' | 'unlink',
  absolutePath: string,
  graceMs = DELETE_GRACE_MS
): Promise<void> {
  if (!absolutePath.toLowerCase().endsWith('.md')) return Promise.resolve()
  const sourcePath = toIndexPath(workspacePath, absolutePath)
  if (sourcePath === null) return Promise.resolve()
  const pending = pendingFor(workspacePath)

  if (kind === 'unlink') {
    return runDatabaseOperation(workspacePath, async () => {
      const db = await getDatabaseDb(workspacePath)
      const previous = pending.get(sourcePath)
      if (previous) clearTimeout(previous.timer)
      const run = (): Promise<void> =>
        runDatabaseOperation(workspacePath, async () => {
          if (pending.get(sourcePath) !== entry) return
          pending.delete(sourcePath)
          const current = await getDatabaseDb(workspacePath)
          const targets = existsSync(absolutePath)
            ? await reindexSource(current, workspacePath, absolutePath)
            : removeSource(current, sourcePath)
          notify(workspacePath, targets)
        })
      const entry: PendingRemoval = {
        hash: indexedHash(db, sourcePath),
        timer: setTimeout(() => void run(), graceMs),
        run
      }
      pending.set(sourcePath, entry)
    })
  }

  return runDatabaseOperation(workspacePath, async () => {
    const db = await getDatabaseDb(workspacePath)
    const back = pending.get(sourcePath)
    if (back) {
      clearTimeout(back.timer)
      pending.delete(sourcePath)
    }
    const targets = await reindexSource(db, workspacePath, absolutePath)
    // Move detection: a note deleted a moment ago with the same bytes is this
    // note's old path. Drop it now instead of after the grace window.
    const hash = kind === 'add' ? indexedHash(db, sourcePath) : null
    if (hash)
      for (const [oldPath, entry] of pending)
        if (entry.hash === hash) {
          clearTimeout(entry.timer)
          pending.delete(oldPath)
          targets.push(...removeSource(db, oldPath))
        }
    notify(workspacePath, targets)
  })
}

/**
 * Watcher hook for a folder. The watcher may report only the folder when it is
 * added or removed, so the notes inside are handled here one by one.
 */
export async function handleBacklinkFolderEvent(
  workspacePath: string,
  kind: 'add' | 'unlink',
  absolutePath: string,
  graceMs = DELETE_GRACE_MS
): Promise<void> {
  const folder = toIndexPath(workspacePath, absolutePath)
  if (folder === null) return
  const notes =
    kind === 'unlink'
      ? await runDatabaseOperation(workspacePath, async () =>
          indexedSourcesUnder(await getDatabaseDb(workspacePath), folder)
        )
      : await listWorkspaceMarkdown(workspacePath, folder, UNLIMITED_SCAN).catch((error) => {
          console.warn('[backlinks] could not list added folder', folder, error)
          return []
        })
  await Promise.all(
    notes.map((note) =>
      handleBacklinkFileEvent(workspacePath, kind, toAbsolutePath(workspacePath, note), graceMs)
    )
  )
}

/** Runs pending removals now (tests, and before a rebuild). */
export async function flushBacklinkRemovals(workspacePath: string): Promise<void> {
  const pending = [...pendingFor(workspacePath).values()]
  for (const entry of pending) clearTimeout(entry.timer)
  await Promise.all(pending.map((entry) => entry.run()))
}

/** Indexes the workspace on open: only notes whose mtime or size changed are read. */
export function reconcileWorkspaceBacklinks(workspacePath: string): Promise<void> {
  // "Updating" covers the wait in the database queue too: lookups queue behind it.
  const pending = (reconciling.get(workspacePath) ?? 0) + 1
  reconciling.set(workspacePath, pending)
  if (pending === 1) statusListener(workspacePath, { updating: true })
  let result: { ms: number; sources: number } | undefined
  return runDatabaseOperation(workspacePath, async () => {
    const started = Date.now()
    const db = await getDatabaseDb(workspacePath)
    const { targets, sources } = await reconcileBacklinks(db, workspacePath)
    result = { ms: Date.now() - started, sources }
    console.log(`[backlinks] indexed ${sources} notes in ${result.ms} ms`)
    notify(workspacePath, targets)
  }).finally(() => {
    const left = (reconciling.get(workspacePath) ?? 1) - 1
    if (left > 0) {
      reconciling.set(workspacePath, left)
      return
    }
    reconciling.delete(workspacePath)
    statusListener(workspacePath, { updating: false, ...result })
  })
}

/** Whether a reconcile of `workspacePath` is queued or running. */
export function isReconcilingBacklinks(workspacePath: string): boolean {
  return reconciling.has(workspacePath)
}

export function rebuildWorkspaceBacklinks(
  workspacePath: string
): Promise<{ targets: string[]; sources: number }> {
  return runDatabaseOperation(workspacePath, async () => {
    const rebuilt = await rebuildBacklinks(await getDatabaseDb(workspacePath), workspacePath)
    notify(workspacePath, rebuilt.targets)
    return rebuilt
  })
}

export function getWorkspaceBacklinks(
  workspacePath: string,
  absoluteTarget: string
): Promise<BacklinkSource[]> {
  return runDatabaseOperation(workspacePath, async () => {
    const target = toIndexPath(workspacePath, absoluteTarget)
    return target === null ? [] : getBacklinks(await getDatabaseDb(workspacePath), target)
  })
}

// ---------------------------------------------------------------------------
// Link rewriting on move

/** Reads, transforms and writes a note; retries once when it changed in between. */
async function patchNote(
  absolutePath: string,
  transform: (raw: string) => { text: string; count: number }
): Promise<number> {
  for (let attempt = 0; ; attempt++) {
    const bytes = await readFile(absolutePath)
    const { text, count } = transform(bytes.toString('utf8'))
    if (!count) return 0
    try {
      await writeFileSafely(absolutePath, text, { base: { hash: hashBytes(bytes) } })
      return count
    } catch (error) {
      const conflict =
        error instanceof SafeWriteError && error.code.startsWith('CONFLICT') && attempt === 0
      if (!conflict) throw error
    }
  }
}

export interface LinkUpdateResult {
  /** Absolute paths of the notes whose text changed. */
  files: string[]
  /** Hrefs rewritten across those notes. */
  links: number
  /** Targets whose backlinks changed. */
  targets: string[]
}

/**
 * Call after the app renamed or moved `oldAbsolutePath` to `newAbsolutePath`
 * (a note, any file, or a folder). Fixes the forward links that broke:
 *
 * - notes elsewhere that link to the moved item (found through the index);
 * - the moved notes' own relative links, whose folder may have changed.
 *
 * Not queued: run it inside runDatabaseOperation (database handlers already are).
 */
export async function updateLinksAfterMove(
  db: Database.Database,
  workspacePath: string,
  oldAbsolutePath: string,
  newAbsolutePath: string
): Promise<LinkUpdateResult> {
  const result: LinkUpdateResult = { files: [], links: 0, targets: [] }
  const oldPath = toIndexPath(workspacePath, oldAbsolutePath)
  const newPath = toIndexPath(workspacePath, newAbsolutePath)
  if (oldPath === null || newPath === null || oldPath === newPath) return result

  const mapTarget = (target: string): string | null =>
    target === oldPath
      ? newPath
      : target.startsWith(`${oldPath}/`)
        ? `${newPath}${target.slice(oldPath.length)}`
        : null
  const isDirectory = (await stat(newAbsolutePath)).isDirectory()

  // The moved notes, by their new path.
  let moved: string[] = []
  if (isDirectory) {
    moved = await listWorkspaceMarkdown(workspacePath, newPath, UNLIMITED_SCAN).catch(() =>
      indexedSourcesUnder(db, oldPath).map((source) => mapTarget(source) ?? source)
    )
    moved = moved.map((note) => note.normalize('NFC'))
  } else if (isIndexedNote(workspacePath, newAbsolutePath)) moved = [newPath]
  const unmap = (note: string): string => `${oldPath}${note.slice(newPath.length)}`

  const targets = new Set<string>()
  const record = (absolutePath: string, count: number): void => {
    if (!count) return
    result.files.push(absolutePath)
    result.links += count
  }

  // Notes elsewhere that point into the moved item.
  for (const source of sourcesLinkingInto(db, oldPath)) {
    if (mapTarget(source) !== null) continue // moved along; handled below
    const absolutePath = toAbsolutePath(workspacePath, source)
    try {
      record(
        absolutePath,
        await patchNote(absolutePath, (raw) =>
          rewriteLinks(raw, { oldSource: source, newSource: source, mapTarget })
        )
      )
      for (const target of await reindexSource(db, workspacePath, absolutePath)) targets.add(target)
    } catch (error) {
      console.warn('[backlinks] could not update links in', source, error)
    }
  }

  // The moved notes: their rows move to the new path and their own links follow.
  for (const source of indexedSourcesUnder(db, oldPath))
    for (const target of removeSource(db, source)) targets.add(target)
  for (const note of moved) {
    const absolutePath = toAbsolutePath(workspacePath, note)
    try {
      record(
        absolutePath,
        await patchNote(absolutePath, (raw) =>
          rewriteLinks(raw, { oldSource: unmap(note), newSource: note, mapTarget })
        )
      )
      for (const target of await reindexSource(db, workspacePath, absolutePath)) targets.add(target)
    } catch (error) {
      console.warn('[backlinks] could not update links in', note, error)
    }
  }

  result.targets = [...new Set([...targets, oldPath, newPath])]
  notify(workspacePath, result.targets)
  return result
}

/** updateLinksAfterMove on the workspace queue, for callers outside the database handlers. */
export function updateWorkspaceLinksAfterMove(
  workspacePath: string,
  oldAbsolutePath: string,
  newAbsolutePath: string
): Promise<LinkUpdateResult> {
  return runDatabaseOperation(workspacePath, async () =>
    updateLinksAfterMove(
      await getDatabaseDb(workspacePath),
      workspacePath,
      oldAbsolutePath,
      newAbsolutePath
    )
  )
}

// ---------------------------------------------------------------------------
// Page API reads (page.links, page.linkGraph)

/** One note's outgoing links and backlinks (`path` is workspace-relative). */
export function getWorkspaceNoteLinks(workspacePath: string, path: string): Promise<NoteLinks> {
  return runDatabaseOperation(workspacePath, async () =>
    readNoteLinks(await getDatabaseDb(workspacePath), workspacePath, path.normalize('NFC'))
  )
}

/** The link graph; waits for a reconcile already queued on workspace open. */
export function getWorkspaceLinkGraph(
  workspacePath: string,
  query: LinkGraphQuery
): Promise<LinkGraph> {
  return runDatabaseOperation(workspacePath, async () =>
    readLinkGraph(await getDatabaseDb(workspacePath), workspacePath, {
      ...query,
      from: query.from?.normalize('NFC')
    })
  )
}

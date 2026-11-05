// Reading, versioning and atomically writing the files a page edits.

import { createHash, randomUUID } from 'crypto'
import {
  chmod,
  link,
  lstat,
  mkdir,
  readFile,
  readdir,
  rename,
  unlink,
  writeFile
} from 'fs/promises'
import { dirname, extname, join } from 'path'
import { badRequest, conflict, fsError, isErrno, pageError } from './errors'

export type DocumentFormat = 'json' | 'text'

/** A file a page reads or writes, already proven to be inside its allowed area. */
export interface DocumentRef {
  /** Name shown in error messages: a resource name or the requested path. */
  label: string
  absolutePath: string
  format: DocumentFormat
  maxBytes: number
  validate: () => Promise<string>
}

export interface PreparedWrite {
  ref: DocumentRef
  /** Current bytes, or null when the write creates the file. */
  original: Buffer | null
  next: Buffer
  mode: number
  /** Absolute backup folder for the original, or null for no backup. */
  backupDirectory: string | null
  keep: number
}

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf])
const BOM_CHAR = '﻿'
const NEW_FILE_MODE = 0o644

export function contentHash(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/** Version a page sends back as `baseVersion` (an ETag value). */
export function documentVersion(bytes: Buffer): string {
  return `"sha256-${contentHash(bytes)}"`
}

export async function readDocument(
  ref: DocumentRef
): Promise<{ bytes: Buffer; version: string; mode: number }> {
  await ref.validate()
  const info = await lstat(ref.absolutePath).catch((error) => {
    throw fsError(error, ref.label)
  })
  // Symlinks are not documents: a link swapped in after a page opened must
  // not redirect its writes.
  if (!info.isFile()) throw badRequest(`${ref.label} is not a regular file`)
  const bytes = await readFile(ref.absolutePath).catch((error) => {
    throw fsError(error, ref.label)
  })
  if (bytes.length > ref.maxBytes)
    throw pageError(413, 'too_large', `${ref.label} exceeds its size limit`)
  if (ref.format === 'json') {
    try {
      JSON.parse(bytes.toString('utf8'))
    } catch {
      throw pageError(422, 'invalid_json', `${ref.label} is not valid JSON`)
    }
  }
  return { bytes, version: documentVersion(bytes), mode: info.mode & 0o777 }
}

/**
 * JSON accepts a value (saved with two-space indentation) or JSON text (saved
 * as written). Text keeps a UTF-8 BOM the file already had, because
 * `Response.text()` strips it and spreadsheet apps need it to detect UTF-8.
 */
export function encodeDocument(
  ref: DocumentRef,
  content: unknown,
  original: Buffer | null
): Buffer {
  let text: string
  if (ref.format === 'json') {
    if (typeof content === 'string') {
      try {
        JSON.parse(content)
      } catch {
        throw pageError(422, 'invalid_json', `${ref.label} must be valid JSON`)
      }
      text = content
    } else if (content === undefined) {
      throw pageError(422, 'invalid_json', `${ref.label} must be a JSON value`)
    } else {
      text = JSON.stringify(content, null, 2) + '\n'
    }
  } else {
    if (typeof content !== 'string')
      throw pageError(422, 'invalid_text', `${ref.label} must be text`)
    text = content
    if (original?.subarray(0, 3).equals(UTF8_BOM) && !text.startsWith(BOM_CHAR))
      text = BOM_CHAR + text
  }
  const bytes = Buffer.from(text, 'utf8')
  if (bytes.length > ref.maxBytes)
    throw pageError(413, 'too_large', `${ref.label} exceeds its size limit`)
  return bytes
}

/** Checks the version a page read against the file on disk right now. */
export async function prepareWrite(
  ref: DocumentRef,
  baseVersion: string | null,
  content: unknown,
  backup: { directory: string | null; keep: number }
): Promise<PreparedWrite> {
  await ref.validate()
  const existing = await lstat(ref.absolutePath).catch((error) => {
    if (isErrno(error, 'ENOENT')) return null
    throw fsError(error, ref.label)
  })
  if (baseVersion === null) {
    if (existing) throw conflict('changed', `${ref.label} already exists`)
    const parent = await lstat(dirname(ref.absolutePath)).catch(() => null)
    if (!parent?.isDirectory())
      throw pageError(404, 'not_found', `The folder for ${ref.label} does not exist`)
    return {
      ref,
      original: null,
      next: encodeDocument(ref, content, null),
      mode: NEW_FILE_MODE,
      backupDirectory: null,
      keep: 0
    }
  }
  if (!existing) throw conflict('deleted', `${ref.label} was deleted after it was read`)
  const current = await readDocument(ref)
  if (current.version !== baseVersion)
    throw conflict('changed', `${ref.label} changed after it was read`)
  return {
    ref,
    original: current.bytes,
    next: encodeDocument(ref, content, current.bytes),
    mode: current.mode,
    backupDirectory: backup.keep > 0 ? backup.directory : null,
    keep: backup.keep
  }
}

async function backupOriginal(
  write: PreparedWrite & { original: Buffer; backupDirectory: string }
): Promise<void> {
  await mkdir(write.backupDirectory, { recursive: true })
  const backupPath = join(
    write.backupDirectory,
    `${Date.now()}-${randomUUID()}${extname(write.ref.absolutePath)}`
  )
  await writeFile(backupPath, write.original, { flag: 'wx', mode: 0o600 })
  const backups = (await readdir(write.backupDirectory)).filter((name) => /^\d+-/.test(name)).sort()
  await Promise.all(
    backups
      .slice(0, Math.max(0, backups.length - write.keep))
      .map((name) => unlink(join(write.backupDirectory, name)).catch(() => {}))
  )
}

/**
 * Writes every file or none of them. Callers hold the workspace lock and have
 * already checked versions with `prepareWrite`. Each original is backed up
 * before it is replaced; on failure, replaced files get their original back
 * and created files are removed.
 */
export async function commitDocuments(writes: PreparedWrite[]): Promise<void> {
  const temporary = writes.map((write) => `${write.ref.absolutePath}.${randomUUID()}.tmp`)
  const committed: PreparedWrite[] = []
  try {
    for (const write of writes) await write.ref.validate()
    for (const [index, write] of writes.entries()) {
      await writeFile(temporary[index], write.next, { flag: 'wx', mode: write.mode })
      await chmod(temporary[index], write.mode)
    }
    for (const write of writes)
      if (write.original && write.backupDirectory)
        await backupOriginal(write as PreparedWrite & { original: Buffer; backupDirectory: string })
    for (const write of writes) await write.ref.validate()
    for (const [index, write] of writes.entries()) {
      if (write.original) {
        await rename(temporary[index], write.ref.absolutePath)
      } else {
        // A hard link creates the file atomically and fails if one appeared.
        await link(temporary[index], write.ref.absolutePath).catch((error) => {
          if (isErrno(error, 'EEXIST'))
            throw conflict('changed', `${write.ref.label} already exists`)
          throw error
        })
      }
      committed.push(write)
    }
  } catch (error) {
    for (const write of committed.reverse()) {
      if (!write.original) {
        await unlink(write.ref.absolutePath).catch(() => {})
        continue
      }
      const restore = `${write.ref.absolutePath}.${randomUUID()}.restore`
      await writeFile(restore, write.original, { flag: 'wx', mode: write.mode })
      await rename(restore, write.ref.absolutePath).catch(async () => {
        await unlink(restore).catch(() => {})
      })
    }
    throw error
  } finally {
    await Promise.all(temporary.map((file) => unlink(file).catch(() => {})))
  }
}

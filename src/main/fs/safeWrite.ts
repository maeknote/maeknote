// Safe file writes: conflict check against a baseline + atomic replacement.
//
// Writing a note unconditionally loses an edit made in another app between
// open and save. Every editor save therefore proves the file still holds the
// bytes it was edited against, then replaces it through a temporary file so a
// crash or a full disk never leaves a half-written note.
//
// KNOWN LIMIT: the check and the rename are separate syscalls. An external
// write landing between the final re-check and the rename is overwritten.
// The window is a few milliseconds; closing it needs OS file locking, which
// other editors do not honour anyway.

import { createHash, randomUUID } from 'crypto'
import { constants, type Stats } from 'fs'
import { access, open, readFile, realpath, rename, stat, unlink, writeFile } from 'fs/promises'
import { basename, dirname, join } from 'path'
import type { FileBaseline, WriteFileErrorCode, WriteFileOptions } from '../../shared/types'
import { ATOMIC_TEMP_SUFFIX } from './ignorePatterns'

export class SafeWriteError extends Error {
  constructor(
    readonly code: WriteFileErrorCode,
    message: string
  ) {
    super(message)
    this.name = 'SafeWriteError'
  }
}

export function hashBytes(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function createBaseline(bytes: Buffer, stats: Pick<Stats, 'mtimeMs'>): FileBaseline {
  return { hash: hashBytes(bytes), mtimeMs: Math.floor(stats.mtimeMs), size: bytes.length }
}

function errnoOf(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'code' in err
    ? String((err as { code: unknown }).code)
    : undefined
}

export function toSafeWriteError(err: unknown, filePath: string): SafeWriteError {
  if (err instanceof SafeWriteError) return err
  const name = basename(filePath)
  switch (errnoOf(err)) {
    case 'EACCES':
    case 'EPERM':
    case 'EROFS':
      return new SafeWriteError('PERMISSION', `No permission to write ${name}`)
    case 'ENOSPC':
    case 'EDQUOT':
      return new SafeWriteError('NO_SPACE', `Not enough disk space to save ${name}`)
    case 'ENOENT':
    case 'ENOTDIR':
      return new SafeWriteError('NOT_FOUND', `The folder of ${name} no longer exists`)
    case 'EISDIR':
      return new SafeWriteError('IS_DIRECTORY', `${name} is a folder`)
    case 'EEXIST':
      return new SafeWriteError('EXISTS', `${name} already exists`)
    default:
      return new SafeWriteError(
        'UNKNOWN',
        err instanceof Error ? err.message : `Failed to write ${name}`
      )
  }
}

async function statOrNull(filePath: string): Promise<Stats | null> {
  try {
    return await stat(filePath)
  } catch (err) {
    if (errnoOf(err) === 'ENOENT') return null
    throw err
  }
}

/**
 * Write through symlinks: renaming onto a link would replace the link itself
 * with a regular file and detach it from its target.
 */
async function resolveWriteTarget(filePath: string): Promise<string> {
  try {
    return await realpath(filePath)
  } catch {
    return filePath
  }
}

async function assertMatchesBase(
  target: string,
  base: Pick<FileBaseline, 'hash'>,
  label: string
): Promise<void> {
  let current: Buffer
  try {
    current = await readFile(target)
  } catch (err) {
    if (errnoOf(err) === 'ENOENT') {
      throw new SafeWriteError('CONFLICT_DELETED', `${label} was deleted or moved outside the app`)
    }
    throw err
  }
  if (hashBytes(current) !== base.hash) {
    throw new SafeWriteError('CONFLICT_CHANGED', `${label} was changed outside the app`)
  }
}

async function writeDurably(path: string, bytes: Buffer, mode: number): Promise<void> {
  const handle = await open(path, 'wx', mode)
  try {
    await handle.writeFile(bytes)
    await handle.datasync()
  } finally {
    await handle.close()
  }
}

/**
 * Write `content` to `filePath`.
 *
 * - `base`: refuse with CONFLICT_CHANGED / CONFLICT_DELETED unless the file
 *   still hashes to `base.hash` (checked before and again right before the
 *   rename). mtime alone never decides: sync tools touch mtimes freely.
 * - `force`: skip the conflict check; a deleted file is recreated.
 * - `createOnly`: fail with EXISTS rather than replace a file.
 *
 * Returns the baseline of the bytes now on disk.
 */
/** `base` only needs the hash: callers that track a hash alone (CSV) can pass it. */
export type SafeWriteOptions = Omit<WriteFileOptions, 'base'> & {
  base?: Pick<FileBaseline, 'hash'> | null
  authorize?: () => void
}

export async function writeFileSafely(
  filePath: string,
  content: string | Buffer,
  options: SafeWriteOptions = {}
): Promise<FileBaseline> {
  const label = basename(filePath)
  const bytes = typeof content === 'string' ? Buffer.from(content, 'utf-8') : content

  try {
    options.authorize?.()
    const target = await resolveWriteTarget(filePath)
    const current = await statOrNull(target)

    if (current?.isDirectory()) {
      throw new SafeWriteError('IS_DIRECTORY', `${label} is a folder`)
    }

    if (options.createOnly) {
      if (current) throw new SafeWriteError('EXISTS', `${label} already exists`)
      options.authorize?.()
      // A brand-new file has nothing to protect; exclusive creation is what matters.
      await writeDurably(target, bytes, 0o666)
      return createBaseline(bytes, await stat(target))
    }

    const base = options.force ? undefined : options.base
    if (base) {
      if (!current) {
        throw new SafeWriteError(
          'CONFLICT_DELETED',
          `${label} was deleted or moved outside the app`
        )
      }
      await assertMatchesBase(target, base, label)
    }

    if (current) await access(target, constants.W_OK)

    const temporary = join(
      dirname(target),
      `.${basename(target)}.${randomUUID().slice(0, 8)}${ATOMIC_TEMP_SUFFIX}`
    )
    let usedTemporary = true
    try {
      options.authorize?.()
      await writeDurably(temporary, bytes, current ? current.mode & 0o777 : 0o666)
    } catch (err) {
      const code = errnoOf(err)
      // A writable file inside a folder we cannot create entries in: keep
      // saving in place rather than refuse a save that used to work.
      if (current && (code === 'EACCES' || code === 'EPERM')) {
        usedTemporary = false
      } else {
        throw err
      }
    }

    try {
      if (base) await assertMatchesBase(target, base, label)
      options.authorize?.()
      if (usedTemporary) {
        await rename(temporary, target)
      } else {
        await writeFile(target, bytes)
      }
    } finally {
      if (usedTemporary) await unlink(temporary).catch(() => {})
    }

    return createBaseline(bytes, await stat(target))
  } catch (err) {
    throw toSafeWriteError(err, filePath)
  }
}

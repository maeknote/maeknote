import { randomUUID, createHash } from 'node:crypto'
import {
  lstat,
  readdir,
  readFile,
  readlink,
  mkdir,
  writeFile,
  symlink,
  chmod,
  utimes,
  rename,
  rm,
  mkdtemp
} from 'node:fs/promises'
import { dirname, join } from 'node:path'

export const SNAPSHOT_LIMITS = { fileBytes: 5_000_000, totalBytes: 50_000_000, entries: 2000 }
interface Entry {
  rel: string
  kind: 'file' | 'dir' | 'link'
  mode: number
  mtime: number
  bytes?: Buffer
  link?: string
}
interface Snapshot {
  path: string
  entries: Entry[]
  size: number
  owner: number
}

// Snapshots are scoped to a renderer; tokens never grant access across windows.
export class DeleteSnapshotStore {
  private snapshots = new Map<string, Snapshot>()
  constructor(private budget = 200_000_000) {}
  discard(tokens: string[], owner: number): void {
    for (const token of tokens)
      if (this.snapshots.get(token)?.owner === owner) this.snapshots.delete(token)
  }
  clear(owner: number): void {
    for (const [token, value] of this.snapshots)
      if (value.owner === owner) this.snapshots.delete(token)
  }
  has(token: string, owner: number): boolean {
    return this.snapshots.get(token)?.owner === owner
  }
  async capture(path: string, owner: number, limits = SNAPSHOT_LIMITS): Promise<string | null> {
    const entries: Entry[] = []
    let size = 0
    const walk = async (rel: string): Promise<void> => {
      const absolute = rel ? join(path, rel) : path
      const info = await lstat(absolute)
      if (entries.length >= limits.entries) throw new Error('Snapshot entry limit')
      const entry: Entry = {
        rel,
        kind: info.isSymbolicLink() ? 'link' : info.isDirectory() ? 'dir' : 'file',
        mode: info.mode,
        mtime: info.mtimeMs
      }
      entries.push(entry)
      if (entry.kind === 'link') entry.link = await readlink(absolute)
      else if (entry.kind === 'dir') {
        // Include hidden files: omitting them would silently lose data on restore.
        for (const name of await readdir(absolute)) await walk(join(rel, name))
      } else {
        if (!info.isFile() || info.size > limits.fileBytes || size + info.size > limits.totalBytes)
          throw new Error('Snapshot size limit')
        entry.bytes = await readFile(absolute)
        size += entry.bytes.length
        if (entry.bytes.length > limits.fileBytes || size > limits.totalBytes)
          throw new Error('Snapshot size limit')
      }
    }
    try {
      await walk('')
    } catch {
      return null
    }
    // Charge metadata too, so empty trees and link-heavy snapshots are bounded.
    const retainedSize =
      size +
      entries.reduce(
        (total, entry) =>
          total + 256 + Buffer.byteLength(entry.rel) + Buffer.byteLength(entry.link ?? ''),
        0
      )
    if (retainedSize > this.budget) return null
    const token = randomUUID()
    this.snapshots.set(token, { path, entries, size: retainedSize, owner })
    let used = [...this.snapshots.values()].reduce((sum, item) => sum + item.size, 0)
    while (used > this.budget || this.snapshots.size > 2500) {
      const oldest = this.snapshots.keys().next().value!
      used -= this.snapshots.get(oldest)!.size
      this.snapshots.delete(oldest)
    }
    return token
  }
  async restore(
    token: string,
    owner: number,
    authorize: (path: string) => void = () => {}
  ): Promise<string> {
    const snapshot = this.snapshots.get(token)
    if (!snapshot || snapshot.owner !== owner) throw new Error('Snapshot is no longer available')
    this.snapshots.delete(token)
    this.snapshots.set(token, snapshot)
    const exists = async (): Promise<boolean> => {
      try {
        await lstat(snapshot.path)
        return true
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
        throw error
      }
    }
    if (await exists()) throw new Error('CONFLICT_EXISTS')
    authorize(snapshot.path)
    const temp = await mkdtemp(join(dirname(snapshot.path), '.maek-restore-'))
    const staged = join(temp, 'item')
    try {
      for (const entry of snapshot.entries) {
        const dest = entry.rel ? join(staged, entry.rel) : staged
        authorize(dest)
        if (entry.kind === 'dir') await mkdir(dest)
        else if (entry.kind === 'link') await symlink(entry.link!, dest)
        else await writeFile(dest, entry.bytes!, { flag: 'wx' })
      }
      for (const entry of [...snapshot.entries].reverse()) {
        if (entry.kind === 'link') continue
        const dest = entry.rel ? join(staged, entry.rel) : staged
        await chmod(dest, entry.mode)
        await utimes(dest, entry.mtime / 1000, entry.mtime / 1000)
      }
      if (await exists()) throw new Error('CONFLICT_EXISTS')
      authorize(snapshot.path)
      await rename(staged, snapshot.path)
      return snapshot.path
    } finally {
      await rm(temp, { recursive: true, force: true })
    }
  }
}

export async function fileFingerprint(path: string): Promise<string | null> {
  try {
    const info = await lstat(path)
    if (info.isSymbolicLink()) return null
    if (info.isDirectory()) return (await readdir(path)).length === 0 ? 'empty-directory' : null
    if (!info.isFile() || info.size > SNAPSHOT_LIMITS.fileBytes) return null
    return createHash('sha256')
      .update(await readFile(path))
      .digest('hex')
  } catch {
    return null
  }
}

import { readFile, stat } from 'fs/promises'
import { createHash } from 'crypto'
import path from 'path'

export interface FileSnapshot {
  fingerprint: string
  hash: string
  mtimeMs: number
  yamlData: Record<string, unknown>
  /** Whether the file opens with a frontmatter block (even an empty one). */
  hasFrontmatter: boolean
}
/** Runtime cache only. Conflict-sensitive commands always read bytes again. */
export class DatabaseFileSnapshots {
  private files = new Map<string, FileSnapshot>()
  readonly metrics = { reads: 0, hits: 0 }
  constructor(
    private parse: (raw: string) => Record<string, unknown>,
    private detectFrontmatter: (raw: string) => boolean = () => true
  ) {}
  async get(filePath: string): Promise<FileSnapshot> {
    const before = await stat(filePath, { bigint: true })
    if (!before.isFile()) throw new Error('Database row is not a file')
    const fingerprint = [before.mtimeNs, before.ctimeNs, before.size, before.ino, before.dev].join(
      ':'
    )
    const cached = this.files.get(filePath)
    if (cached?.fingerprint === fingerprint) {
      this.metrics.hits++
      return cached
    }
    const bytes = await readFile(filePath)
    const after = await stat(filePath, { bigint: true })
    if ([after.mtimeNs, after.ctimeNs, after.size, after.ino, after.dev].join(':') !== fingerprint)
      throw new Error('Database changed during refresh. Retry.')
    this.metrics.reads++
    const raw = bytes.toString('utf8')
    const snapshot = {
      fingerprint,
      hash: createHash('sha256').update(bytes).digest('hex'),
      mtimeMs: Math.floor(Number(after.mtimeNs) / 1e6),
      yamlData: this.parse(raw),
      hasFrontmatter: this.detectFrontmatter(raw)
    }
    this.files.set(filePath, snapshot)
    return snapshot
  }
  /** Drops cached files below `root` that are not in `keep` (absolute paths). */
  retainUnder(root: string, keep: Set<string>): void {
    const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`
    for (const key of this.files.keys())
      if (key.startsWith(prefix) && !keep.has(key)) this.files.delete(key)
  }
  retain(folder: string, names: Set<string>): void {
    for (const key of this.files.keys())
      if (path.dirname(key) === folder && !names.has(path.basename(key))) this.files.delete(key)
  }
}

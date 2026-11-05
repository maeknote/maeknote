import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { z } from 'zod'
import { assertPublicPath, canonicalPath, pathContains } from './paths'

const records = z
  .object({ version: z.literal(1), roots: z.array(z.string()), files: z.array(z.string()) })
  .strict()
interface WindowFiles {
  generation: number
  root: string | null
  files: Set<string>
  sources: Set<string>
  creationParents: Set<string>
}

/** Main owns approvals; renderer-supplied paths never create them. */
export class FileAuthority {
  private readonly roots = new Set<string>()
  private readonly files = new Set<string>()
  private readonly windows = new Map<number, WindowFiles>()
  private nextGeneration = 0
  private readonly recordPath: string

  constructor(appData: string, legacyRoots: string[]) {
    this.recordPath = join(appData, '.maek', 'file-access.json')
    if (existsSync(this.recordPath)) {
      try {
        const value: unknown = JSON.parse(readFileSync(this.recordPath, 'utf8'))
        const parsed = records.safeParse(value)
        if (parsed.success) {
          for (const path of parsed.data.roots) this.roots.add(assertPublicPath(path))
          for (const path of parsed.data.files) this.files.add(assertPublicPath(path))
        }
      } catch {
        this.roots.clear()
        this.files.clear()
      }
    } else {
      for (const path of legacyRoots) {
        try {
          this.roots.add(assertPublicPath(path))
        } catch {
          /* Ignore invalid legacy entries. */
        }
      }
      this.persist()
    }
  }

  private persist(): void {
    mkdirSync(dirname(this.recordPath), { recursive: true, mode: 0o700 })
    const temporary = `${this.recordPath}.${randomUUID()}.tmp`
    writeFileSync(
      temporary,
      JSON.stringify({ version: 1, roots: [...this.roots], files: [...this.files] }),
      { mode: 0o600, flag: 'wx' }
    )
    renameSync(temporary, this.recordPath)
  }

  private window(owner: number): WindowFiles {
    const state = this.windows.get(owner)
    if (!state) throw new Error('Window access is not available')
    return state
  }

  registerWindow(owner: number, root: string | null): void {
    this.windows.set(owner, {
      generation: ++this.nextGeneration,
      root: null,
      files: new Set(),
      sources: new Set(),
      creationParents: new Set()
    })
    if (root) this.activate(owner, root)
  }

  closeWindow(owner: number): void {
    this.windows.delete(owner)
  }

  approveRoot(path: string): void {
    const actual = assertPublicPath(path)
    this.roots.add(actual)
    this.persist()
  }

  forgetRoot(path: string): void {
    const actual = canonicalPath(path)
    this.roots.delete(actual)
    for (const [owner, state] of this.windows) if (state.root === actual) this.activate(owner, null)
    this.persist()
  }

  generation(owner: number): number {
    return this.window(owner).generation
  }

  requireRoot(path: string): string {
    const actual = assertPublicPath(path)
    if (!this.roots.has(actual))
      throw new Error('Select this workspace with the folder picker first')
    const metadata = canonicalPath(join(actual, '.maek'))
    if (!pathContains(actual, metadata)) throw new Error('Workspace metadata leaves its folder')
    assertPublicPath(metadata, true)
    return actual
  }

  activate(owner: number, path: string | null): void {
    const state = this.window(owner)
    const next = path ? this.requireRoot(path) : null
    if (state.root !== next) {
      state.generation = ++this.nextGeneration
      state.sources.clear()
      state.files.clear()
    }
    state.root = next
  }

  approveCreationParent(owner: number, path: string): void {
    this.window(owner).creationParents.add(assertPublicPath(path))
  }

  requireCreationParent(owner: number, path: string, defaultParent: string): void {
    const actual = assertPublicPath(path)
    if (actual !== canonicalPath(defaultParent) && !this.window(owner).creationParents.has(actual))
      throw new Error('Select the workspace location first')
  }

  approveSource(owner: number, path: string): string {
    const actual = assertPublicPath(path)
    this.window(owner).sources.add(actual)
    return path
  }

  approveFile(owner: number, path: string): void {
    const actual = assertPublicPath(path)
    this.window(owner).files.add(actual)
    this.files.add(actual)
    this.persist()
  }

  rememberReadFile(owner: number, path: string): void {
    const actual = this.check(owner, path)
    const root = this.window(owner).root
    if (!root || !pathContains(root, actual)) this.approveFile(owner, path)
  }

  check(
    owner: number,
    path: string,
    mode: 'read' | 'write' | 'source' = 'read',
    metadata = false
  ): string {
    const actual = assertPublicPath(path, metadata)
    const state = this.window(owner)
    if (state.root && pathContains(state.root, actual)) return actual
    if (mode !== 'write' && (state.files.has(actual) || this.files.has(actual))) return actual
    if (mode !== 'write' && [...state.sources].some((source) => pathContains(source, actual)))
      return actual
    throw new Error('File access is not allowed for this window')
  }

  async tree(owner: number, path: string, mode: 'read' | 'write' | 'source'): Promise<void> {
    const walk = async (target: string, nested: boolean): Promise<void> => {
      const entry = join(canonicalPath(dirname(target)), basename(target))
      const info = await lstat(target)
      if (mode === 'write' && info.isSymbolicLink()) {
        const actual = assertPublicPath(dirname(entry), nested)
        const root = this.window(owner).root
        if (!root || !pathContains(root, actual)) throw new Error('File access is not allowed')
        return
      }
      this.check(owner, target, mode, nested)
      if (info.isDirectory())
        for (const name of await readdir(target)) await walk(join(target, name), true)
    }
    await walk(path, false)
  }
}

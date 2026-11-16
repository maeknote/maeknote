import { readFileSync, statSync } from 'fs'
import { basename, dirname, isAbsolute, join, relative, sep } from 'path'
import picomatch from 'picomatch'
import ignore from 'ignore'
import { readExplorerSettings } from './explorerSettings'
import { isProtectedChild, isProtectedPath } from '../security/paths'

const globCache = new Map<string, ReturnType<typeof picomatch>>()
const gitCache = new Map<string, { stamp: string; rules: ReturnType<typeof ignore> }>()

function gitRules(file: string): ReturnType<typeof ignore> | null {
  try {
    const stat = statSync(file)
    const stamp = `${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`
    const cached = gitCache.get(file)
    if (cached?.stamp === stamp) return cached.rules
    const rules = ignore().add(readFileSync(file, 'utf8'))
    gitCache.set(file, { stamp, rules })
    return rules
  } catch {
    gitCache.delete(file)
    return null
  }
}

/**
 * What a walker already knows about an entry it read from a folder. With it,
 * a plain entry is checked against protected paths without a `realpathSync`.
 */
export interface ExcludeHint {
  /** Canonical (real) path of the folder that holds the entry. */
  canonicalDir: string
  /** Whether the entry is a symbolic link; links keep the full check. */
  isSymlink: boolean
}

export type ExcludeMatcher = (path: string, isDir: boolean, hint?: ExcludeHint) => boolean

/** Match lexical workspace paths; never rewrite a path used by the filesystem. */
export function getExcludeMatcher(rootPath: string): ExcludeMatcher {
  const settings = readExplorerSettings(rootPath)
  const patterns = settings.excludePatterns ?? []
  const key = JSON.stringify(patterns)
  let globs = globCache.get(key)
  if (!globs) {
    globs = picomatch(patterns, { dot: true })
    globCache.set(key, globs)
  }
  return (path, isDir, hint) => {
    try {
      const protectedPath =
        hint && !hint.isSymlink
          ? isProtectedChild(hint.canonicalDir, basename(path))
          : isProtectedPath(path)
      if (protectedPath) return true
    } catch {
      return true
    }
    // Nothing else can match: skip the per-entry path work (most workspaces).
    if (patterns.length === 0 && !settings.respectGitignore) return false
    const rel = relative(rootPath, path).split(sep).join('/')
    if (!rel || rel === '..' || rel.startsWith('../') || isAbsolute(rel)) return false
    const segments = rel.split('/')
    // Excluded directories also exclude descendants (including explicit file watches).
    for (let i = 1; i <= segments.length; i++) {
      const prefix = segments.slice(0, i).join('/')
      if (globs(prefix) || ((i < segments.length || isDir) && globs(`${prefix}/`))) return true
    }
    if (!settings.respectGitignore) return false
    let ignored = false
    for (let i = 0; i < segments.length; i++) {
      const base = segments.slice(0, i).join('/')
      const rules = gitRules(join(rootPath, base, '.gitignore'))
      if (!rules) continue
      const target = segments.slice(i).join('/') + (isDir ? '/' : '')
      const result = rules.test(target)
      if (result.ignored) ignored = true
      if (result.unignored) ignored = false
      // Git cannot re-include children of an excluded parent.
      const parent = dirname(target)
      if (parent !== '.' && rules.ignores(`${parent}/`)) return true
    }
    return ignored
  }
}

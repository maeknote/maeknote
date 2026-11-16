import { workspaceMetadataPath } from '../security/paths'
// Per-workspace explorer settings shared by the scanner, the watcher and the
// renderer. Stored in `<workspace>/.maek/explorer-settings.json`.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync, renameSync } from 'fs'
import { join, relative, sep } from 'path'
import type { ExplorerSettings } from '../../shared/types'
import {
  isHiddenEntryName,
  isHiddenRelativePath,
  normalizeShownHiddenPaths
} from '../../shared/hiddenPaths'

export { isHiddenEntryName }

export const EXPLORER_SETTINGS_FILE = join('.maek', 'explorer-settings.json')

/** Dot files and folders are hidden until the user shows them. */
export const DEFAULT_EXPLORER_SETTINGS: ExplorerSettings = {
  showHiddenFiles: false,
  shownHiddenPaths: [],
  watchMode: 'native',
  excludePatterns: [],
  respectGitignore: false,
  dismissedFolderHints: [],
  deferredFolders: []
}

/** Workspace-relative folder paths, trimmed, without duplicates or escapes. */
function normalizeFolderList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const folders = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().replace(/^\/+|\/+$/g, ''))
    .filter((item) => item.length > 0 && !item.split('/').includes('..'))
  return [...new Set(folders)].slice(0, 200)
}

const cache = new Map<string, { mtimeMs: number; settings: ExplorerSettings }>()

function settingsPath(rootPath: string): string {
  return workspaceMetadataPath(rootPath, 'explorer-settings.json')
}

function normalize(value: unknown): ExplorerSettings {
  const parsed = (value ?? {}) as Partial<ExplorerSettings>
  return {
    showHiddenFiles:
      typeof parsed.showHiddenFiles === 'boolean'
        ? parsed.showHiddenFiles
        : DEFAULT_EXPLORER_SETTINGS.showHiddenFiles,
    shownHiddenPaths: normalizeShownHiddenPaths(parsed.shownHiddenPaths),
    watchMode: parsed.watchMode === 'polling' ? 'polling' : 'native',
    excludePatterns: Array.isArray(parsed.excludePatterns)
      ? parsed.excludePatterns.filter(
          (p): p is string => typeof p === 'string' && p.trim().length > 0
        )
      : [],
    respectGitignore: parsed.respectGitignore === true,
    dismissedFolderHints: normalizeFolderList(parsed.dismissedFolderHints),
    deferredFolders: normalizeFolderList(parsed.deferredFolders)
  }
}

/** Reads the settings (cached by mtime). Missing or invalid files give defaults. */
export function readExplorerSettings(rootPath: string): ExplorerSettings {
  const file = settingsPath(rootPath)
  try {
    if (!existsSync(file)) return DEFAULT_EXPLORER_SETTINGS
    const { mtimeMs } = statSync(file)
    const cached = cache.get(rootPath)
    if (cached && cached.mtimeMs === mtimeMs) return cached.settings
    const settings = normalize(JSON.parse(readFileSync(file, 'utf8')))
    cache.set(rootPath, { mtimeMs, settings })
    return settings
  } catch {
    return DEFAULT_EXPLORER_SETTINGS
  }
}

/** Writes the settings atomically and updates the cache. */
export function writeExplorerSettings(rootPath: string, next: ExplorerSettings): ExplorerSettings {
  const settings = normalize(next)
  const file = settingsPath(rootPath)
  mkdirSync(join(rootPath, '.maek'), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(settings, null, 2) + '\n', 'utf8')
  renameSync(tmp, file)
  cache.set(rootPath, { mtimeMs: statSync(file).mtimeMs, settings })
  return settings
}

/** Workspace-relative, '/'-separated form of `candidate` ('' for the root itself). */
export function toWorkspaceRelative(rootPath: string, candidate: string): string {
  const rel = relative(rootPath, candidate)
  if (!rel || rel.startsWith('..')) return ''
  return sep === '/' ? rel : rel.split(sep).join('/')
}

/**
 * Whether a path below `rootPath` has a hidden segment that is not in
 * `shown` (root's own segments ignored).
 */
export function isHiddenWorkspacePath(
  rootPath: string,
  candidate: string,
  shown: ReadonlySet<string> = new Set()
): boolean {
  const rel = toWorkspaceRelative(rootPath, candidate)
  return rel !== '' && isHiddenRelativePath(rel, shown)
}

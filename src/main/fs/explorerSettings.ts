// Per-workspace explorer settings shared by the scanner, the watcher and the
// renderer. Stored in `<workspace>/.maek/explorer-settings.json`.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync, renameSync } from 'fs'
import { join, relative, sep } from 'path'
import type { ExplorerSettings } from '../../shared/types'

export const EXPLORER_SETTINGS_FILE = join('.maek', 'explorer-settings.json')

/** Workspace settings folders keep their own projection and are never "hidden". */
const SETTINGS_FOLDERS = new Set(['.maek', '.codex', '.claude'])

/** Defaults match the explorer before the toggle existed: dotfiles are shown. */
export const DEFAULT_EXPLORER_SETTINGS: ExplorerSettings = { showHiddenFiles: true }

const cache = new Map<string, { mtimeMs: number; settings: ExplorerSettings }>()

function settingsPath(rootPath: string): string {
  return join(rootPath, EXPLORER_SETTINGS_FILE)
}

function normalize(value: unknown): ExplorerSettings {
  const parsed = (value ?? {}) as Partial<ExplorerSettings>
  return {
    showHiddenFiles:
      typeof parsed.showHiddenFiles === 'boolean'
        ? parsed.showHiddenFiles
        : DEFAULT_EXPLORER_SETTINGS.showHiddenFiles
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

/** A dot-prefixed entry name other than a workspace settings folder. */
export function isHiddenEntryName(name: string): boolean {
  return name.startsWith('.') && !SETTINGS_FOLDERS.has(name)
}

/** Whether a path below `rootPath` has a hidden segment (root's own segments ignored). */
export function isHiddenWorkspacePath(rootPath: string, candidate: string): boolean {
  const rel = relative(rootPath, candidate)
  if (!rel || rel.startsWith('..')) return false
  return rel.split(sep).some(isHiddenEntryName)
}

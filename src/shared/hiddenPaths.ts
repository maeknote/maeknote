// Hidden-path rule shared by the scanner, the watcher and the renderer
// projection, so all three agree on what the explorer shows.
//
// A dot-prefixed entry is hidden unless "show hidden files" is on or the
// entry's workspace-relative path is in the shown list. Everything inside a
// shown entry follows the same rule again, segment by segment.

/** Whether an entry name is dot-prefixed (a hidden file or folder). */
export function isHiddenEntryName(name: string): boolean {
  return name.startsWith('.')
}

/**
 * Whether a workspace-relative path ('/'-separated) has a hidden segment that
 * the user has not chosen to show.
 */
export function isHiddenRelativePath(relativePath: string, shown: ReadonlySet<string>): boolean {
  let prefix = ''
  for (const segment of relativePath.split('/')) {
    if (!segment) continue
    prefix = prefix ? `${prefix}/${segment}` : segment
    if (isHiddenEntryName(segment) && !shown.has(prefix)) return true
  }
  return false
}

/** Cleans a stored list of shown paths: strings only, no duplicates, sorted. */
export function normalizeShownHiddenPaths(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const paths = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.split(/[\\/]/).filter(Boolean).join('/'))
    .filter((item) => item.length > 0 && !item.split('/').includes('..'))
  return Array.from(new Set(paths)).sort()
}

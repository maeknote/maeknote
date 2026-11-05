// Workspace link helpers shared by the editor (renderer) and the backlink
// index and link rewriting (main). Note links are relative Markdown links such
// as `[Plan](../projects/Plan.md)`; file-name segments are percent-encoded.

/** Whether an href points into the workspace (not a URL, mail link or bare fragment). */
export function isWorkspaceLinkHref(href: string): boolean {
  if (!href) return false
  if (/^(https?:\/\/|mailto:|tel:|#|data:|file:)/.test(href)) return false
  return true
}

/** Any `scheme:` prefix (obsidian:, ftp:, javascript: …). Such links never point at a file. */
export function hasUrlScheme(href: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(href)
}

function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

/** Path part of an href, decoded, without `?query` or `#fragment`. */
export function decodeInternalHrefPath(path: string): string {
  const [pathWithoutHash] = path.split('#')
  const [pathWithoutQuery] = pathWithoutHash.split('?')
  return pathWithoutQuery.split('/').map(decodePathSegment).join('/')
}

/** Encodes file-name segments; keeps `/`, `.` and `..` readable. */
export function encodeInternalHrefPath(path: string): string {
  return path
    .split('/')
    .map((segment) => {
      if (segment === '.' || segment === '..' || segment === '') return segment
      return encodeURIComponent(segment)
    })
    .join('/')
}

/** Splits an href into its path and the `?query` / `#fragment` suffix (kept as written). */
export function splitHrefSuffix(href: string): { path: string; suffix: string } {
  const start = href.search(/[?#]/)
  return start < 0
    ? { path: href, suffix: '' }
    : { path: href.slice(0, start), suffix: href.slice(start) }
}

/**
 * Normalizes a workspace-relative path: forward slashes, no `.` or empty
 * segments, NFC. Returns null when `..` climbs out of the workspace.
 */
export function normalizeWorkspacePath(path: string): string | null {
  const out: string[] = []
  for (const segment of path.normalize('NFC').split('/')) {
    if (!segment || segment === '.') continue
    if (segment === '..') {
      if (!out.length) return null
      out.pop()
      continue
    }
    out.push(segment)
  }
  return out.join('/')
}

function directoryOf(relativePath: string): string {
  const index = relativePath.lastIndexOf('/')
  return index < 0 ? '' : relativePath.slice(0, index)
}

/**
 * Workspace-relative target of an href written in `sourcePath` (also
 * workspace-relative). Null for URLs, bare fragments, absolute paths and
 * links that leave the workspace.
 */
export function resolveWorkspaceHref(sourcePath: string, href: string): string | null {
  const trimmed = href.trim()
  if (!isWorkspaceLinkHref(trimmed) || hasUrlScheme(trimmed)) return null
  const decoded = decodeInternalHrefPath(trimmed)
  if (!decoded || decoded.startsWith('/')) return null
  const dir = directoryOf(sourcePath)
  const target = normalizeWorkspacePath(dir ? `${dir}/${decoded}` : decoded)
  return target ? target : null
}

/** Encoded relative href from one workspace file to another, like `./B.md` or `../x/B.md`. */
export function workspaceRelativeHref(fromPath: string, toPath: string): string {
  const fromParts = directoryOf(fromPath).split('/').filter(Boolean)
  const toParts = toPath.split('/').filter(Boolean)
  let common = 0
  while (
    common < fromParts.length &&
    common < toParts.length &&
    fromParts[common] === toParts[common]
  )
    common++
  const ups = fromParts.length - common
  const result = [...Array(ups).fill('..'), ...toParts.slice(common)].join('/')
  return encodeInternalHrefPath(result.startsWith('..') ? result : `./${result}`)
}

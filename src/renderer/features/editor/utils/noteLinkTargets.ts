// Which file each note link in a document points at, for missing-link marks.
// Resolution matches the click handler (`openWorkspaceTargetHref`), so a link
// is marked missing exactly when clicking it would look for a file that is gone.

import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { isPathAtOrUnder } from '@shared/pathKey'
import { decodeInternalHrefPath, hasUrlScheme, isWorkspaceLinkHref } from '@shared/workspaceLinks'
import { dirname, resolvePath } from '@renderer/lib/pathUtils'

export interface NoteLinkRange {
  from: number
  to: number
  /** Absolute path the link opens. */
  target: string
}

/**
 * Absolute path a note link opens, or null when the link is not a file in the
 * workspace (URLs, `scheme:` links, bare `#fragment`, paths outside the root).
 */
export function noteLinkTargetPath(
  href: string,
  notePath: string,
  rootPath: string
): string | null {
  if (!isWorkspaceLinkHref(href) || hasUrlScheme(href)) return null
  if (!decodeInternalHrefPath(href)) return null
  const target = resolvePath(dirname(notePath), href)
  if (target === rootPath || !isPathAtOrUnder(target, rootPath)) return null
  return target
}

/** Every note link in the document with its target; adjacent pieces of one link are merged. */
export function collectNoteLinks(
  doc: ProseMirrorNode,
  notePath: string,
  rootPath: string
): NoteLinkRange[] {
  const ranges: NoteLinkRange[] = []
  doc.descendants((node, pos) => {
    if (!node.isText) return true
    const mark = node.marks.find((candidate) => candidate.type.name === 'link')
    const href = typeof mark?.attrs.href === 'string' ? mark.attrs.href : ''
    const target = href ? noteLinkTargetPath(href, notePath, rootPath) : null
    if (!target) return false
    const from = pos
    const to = pos + node.nodeSize
    const last = ranges[ranges.length - 1]
    if (last && last.to === from && last.target === target) last.to = to
    else ranges.push({ from, to, target })
    return false
  })
  return ranges
}

/** Ranges whose target is missing, given `exists[i]` for `targets[i]`. */
export function missingRanges(
  links: readonly NoteLinkRange[],
  targets: readonly string[],
  exists: readonly boolean[]
): Array<{ from: number; to: number }> {
  const missing = new Set(targets.filter((_, index) => exists[index] === false))
  return links.filter((link) => missing.has(link.target)).map(({ from, to }) => ({ from, to }))
}

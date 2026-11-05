// Finds the workspace links written in a note, and rewrites them after a move.
//
// markdown-it decides what is a link, so code spans, code blocks, HTML and
// frontmatter never count. Paths are workspace-relative with forward slashes
// and NFC, the same keys the All notes rows use.

import MarkdownIt from 'markdown-it'
import type Token from 'markdown-it/lib/token.mjs'
import { splitMarkdownFile } from '../../shared/frontmatter'
import {
  isWorkspaceLinkHref,
  resolveWorkspaceHref,
  splitHrefSuffix,
  workspaceRelativeHref
} from '../../shared/workspaceLinks'

const markdown = new MarkdownIt({ html: true, linkify: false })

export interface ExtractedLink {
  /** Workspace-relative target, NFC. */
  target: string
  /** 1-based line in the whole file (frontmatter included). */
  line: number
  /** Plain text of that line, for the Backlinks snippet. */
  text: string
  /** `![](...)` embeds: kept so moves can fix them, never listed as backlinks. */
  embed: boolean
}

const SNIPPET_LIMIT = 200

function bodyOf(raw: string): { body: string; lineOffset: number } {
  const { body } = splitMarkdownFile(raw)
  const head = raw.slice(0, raw.length - body.length)
  return { body, lineOffset: head.split('\n').length - 1 }
}

/** Line ranges ([start, end), body lines) of every block that holds a link or image. */
function linkBlocks(tokens: Token[]): Array<{ start: number; end: number; inline: Token }> {
  const blocks: Array<{ start: number; end: number; inline: Token }> = []
  let enclosing: [number, number] | null = null
  for (const token of tokens) {
    if (token.map && token.type !== 'inline') enclosing = token.map as [number, number]
    if (token.type !== 'inline' || !token.children) continue
    if (!token.children.some((child) => child.type === 'link_open' || child.type === 'image'))
      continue
    const map = (token.map as [number, number] | null) ?? enclosing
    if (map) blocks.push({ start: map[0], end: map[1], inline: token })
  }
  return blocks
}

/** Links in a note's body. `sourcePath` is the note's workspace-relative path. */
export function extractLinks(raw: string, sourcePath: string): ExtractedLink[] {
  const { body, lineOffset } = bodyOf(raw)
  const links: ExtractedLink[] = []
  for (const { start, inline } of linkBlocks(markdown.parse(body, {}))) {
    const lineTexts: string[] = ['']
    const found: Array<{ href: string; lineIndex: number; embed: boolean }> = []
    const add = (text: string): void => {
      lineTexts[lineTexts.length - 1] += text
    }
    for (const child of inline.children ?? []) {
      if (child.type === 'softbreak' || child.type === 'hardbreak') lineTexts.push('')
      else if (child.type === 'text' || child.type === 'code_inline') add(child.content)
      else if (child.type === 'link_open')
        found.push({
          href: child.attrGet('href') ?? '',
          lineIndex: lineTexts.length - 1,
          embed: false
        })
      else if (child.type === 'image') {
        found.push({
          href: child.attrGet('src') ?? '',
          lineIndex: lineTexts.length - 1,
          embed: true
        })
        add(child.content)
      }
    }
    for (const { href, lineIndex, embed } of found) {
      const target = resolveWorkspaceHref(sourcePath, href)
      if (!target) continue
      links.push({
        target,
        line: lineOffset + start + lineIndex + 1,
        text: lineTexts[lineIndex].trim().replace(/\s+/g, ' ').slice(0, SNIPPET_LIMIT),
        embed
      })
    }
  }
  return links
}

// ---------------------------------------------------------------------------
// Rewriting

export interface RewriteOptions {
  /** Where the note was when its hrefs were written. */
  oldSource: string
  /** Where the note is now (same as oldSource when only targets moved). */
  newSource: string
  /** New path for a target that moved; null when it did not. */
  mapTarget: (target: string) => string | null
}

/** Same length as `line`, with inline code spans blanked so `](` inside them is not read. */
function maskCodeSpans(line: string): string {
  return line.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (span) => ' '.repeat(span.length))
}

/** Parses a link destination starting at `from`. Returns its inner range. */
function readDestination(line: string, from: number): { start: number; end: number } | null {
  let index = from
  while (line[index] === ' ' || line[index] === '\t') index++
  if (line[index] === '<') {
    const close = line.indexOf('>', index + 1)
    return close < 0 ? null : { start: index + 1, end: close }
  }
  const start = index
  let depth = 0
  for (; index < line.length; index++) {
    const char = line[index]
    if (char === '\\') {
      index++
      continue
    }
    if (char === ' ' || char === '\t') break
    if (char === '(') depth++
    else if (char === ')') {
      if (depth === 0) break
      depth--
    }
  }
  return index > start ? { start, end: index } : null
}

const REFERENCE_DEFINITION = /^( {0,3}\[(?:[^\]\\]|\\.)+\]:[ \t]*)/

/** The href to write instead of `href`, or null when it still points at the right place. */
function rewriteHref(href: string, options: RewriteOptions): string | null {
  if (!isWorkspaceLinkHref(href)) return null
  const { path, suffix } = splitHrefSuffix(href)
  if (!path) return null
  const oldTarget = resolveWorkspaceHref(options.oldSource, path)
  if (!oldTarget) return null
  const newTarget = options.mapTarget(oldTarget) ?? oldTarget
  if (resolveWorkspaceHref(options.newSource, path) === newTarget) return null
  let next = workspaceRelativeHref(options.newSource, newTarget)
  // Keep the author's style: `B.md` stays without `./`, so moving back restores the bytes.
  if (next.startsWith('./') && !path.startsWith('./') && !path.startsWith('../'))
    next = next.slice(2)
  return `${next}${suffix}`
}

/**
 * Rewrites the note's hrefs so every link still reaches its target after a
 * move. Only the destination text changes; the rest of the file stays byte for
 * byte. `count` is the number of hrefs changed.
 */
export function rewriteLinks(
  raw: string,
  options: RewriteOptions
): { text: string; count: number } {
  const { body } = bodyOf(raw)
  const tokens = markdown.parse(body, {})
  const newline = raw.includes('\r\n') ? '\r\n' : '\n'
  const lines = body.split(newline)

  const inlineLines = new Set<number>()
  for (const { start, end } of linkBlocks(tokens))
    for (let line = start; line < end; line++) inlineLines.add(line)
  // Reference definitions produce no tokens: look for them on lines no block covers.
  const covered = new Set<number>()
  for (const token of tokens)
    if (token.map && token.level === 0)
      for (let line = token.map[0]; line < token.map[1]; line++) covered.add(line)

  let count = 0
  // `start`/`end` are the destination without its angle brackets; the
  // encoded href never has spaces, so either form stays valid.
  const replace = (lineIndex: number, start: number, end: number): void => {
    const line = lines[lineIndex]
    const next = rewriteHref(line.slice(start, end), options)
    if (next === null) return
    lines[lineIndex] = `${line.slice(0, start)}${next}${line.slice(end)}`
    count++
  }

  for (const lineIndex of inlineLines) {
    if (lineIndex >= lines.length) continue
    // Work right to left so earlier offsets stay valid.
    const masked = maskCodeSpans(lines[lineIndex])
    const destinations: Array<{ start: number; end: number }> = []
    for (let at = masked.indexOf(']('); at >= 0; at = masked.indexOf('](', at + 2)) {
      const destination = readDestination(masked, at + 2)
      if (destination) destinations.push(destination)
    }
    for (const { start, end } of destinations.reverse()) replace(lineIndex, start, end)
  }

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    if (covered.has(lineIndex)) continue
    const match = REFERENCE_DEFINITION.exec(lines[lineIndex])
    if (!match) continue
    const destination = readDestination(lines[lineIndex], match[1].length)
    if (destination) replace(lineIndex, destination.start, destination.end)
  }

  if (!count) return { text: raw, count: 0 }
  return { text: raw.slice(0, raw.length - body.length) + lines.join(newline), count }
}

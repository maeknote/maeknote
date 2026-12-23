// SPDX-License-Identifier: MIT

// Frontmatter split/compose — the one implementation shared by the editor
// (renderer) and the database writer (main). Two copies drift, and drifting
// boundaries silently rewrite files on round-trip.
//
// `bodySeparator` keeps the exact bytes between the closing fence and the
// body, so an unedited file re-composes byte-identically whether it was stored
// as `---\nfm\n---\nbody`, `---\nfm\n---\n\nbody` or with several blank lines.

import { isMap, isScalar, parseDocument } from 'yaml'

export const FRONTMATTER_FENCE = '---'

export type LineEnding = '\n' | '\r\n'

export interface SplitMarkdownFile {
  /** YAML between the fences (fences excluded). `null` = no frontmatter. */
  frontmatterRaw: string | null
  /** Document body after the closing fence and its separator. */
  body: string
  lineEnding: LineEnding
  /** Exact text between the closing fence and the body. */
  bodySeparator: string
  /** UTF-8 byte order mark before the opening fence ('' when absent). */
  bom: string
}

export function detectLineEnding(raw: string): LineEnding {
  return raw.includes('\r\n') ? '\r\n' : '\n'
}

function trimSingleLeadingBlankLine(raw: string): string {
  if (raw.startsWith('\r\n')) return raw.slice(2)
  if (raw.startsWith('\n')) return raw.slice(1)
  return raw
}

export function splitMarkdownFile(rawFile: string): SplitMarkdownFile {
  const lineEnding = detectLineEnding(rawFile)
  const noFrontmatter = {
    frontmatterRaw: null,
    body: rawFile,
    lineEnding,
    bodySeparator: '',
    bom: ''
  }
  // A BOM before the fence still starts a frontmatter block; it is kept
  // separately so compose can put it back.
  const bom = rawFile.startsWith('\uFEFF') ? '\uFEFF' : ''
  const content = rawFile.slice(bom.length)

  if (
    !content.startsWith(`${FRONTMATTER_FENCE}\n`) &&
    !content.startsWith(`${FRONTMATTER_FENCE}\r\n`)
  ) {
    return noFrontmatter
  }

  // Group 2 keeps the newline after the closing fence so the separator can be
  // rebuilt exactly.
  const match = content.match(/^---(?:\r\n|\n)([\s\S]*?)(?:\r\n|\n)---(?:(\r\n|\n)([\s\S]*))?$/)
  if (!match) return noFrontmatter

  const frontmatterRaw = match[1] ?? ''
  // File ends at the closing fence: frontmatter-only, no separator.
  if (match[2] === undefined) {
    return { frontmatterRaw, body: '', lineEnding, bodySeparator: '', bom }
  }

  const afterFence = match[2] + (match[3] ?? '')
  const body = trimSingleLeadingBlankLine(match[3] ?? '')
  return {
    frontmatterRaw,
    body,
    lineEnding,
    bodySeparator: afterFence.slice(0, afterFence.length - body.length),
    bom
  }
}

/**
 * Inverse of splitMarkdownFile.
 *
 * Pass the split's `bodySeparator` for a byte-exact round-trip. Omit it for
 * the canonical form (one blank line), used for newly created frontmatter.
 * Pass the split's `bom` to keep a byte order mark in front of the fence.
 */
export function composeMarkdownFile(
  frontmatterRaw: string | null,
  body: string,
  lineEnding: LineEnding = '\n',
  bodySeparator?: string,
  bom = ''
): string {
  if (frontmatterRaw === null) return body

  const block = `${bom}${FRONTMATTER_FENCE}${lineEnding}${frontmatterRaw}${lineEnding}${FRONTMATTER_FENCE}`

  if (bodySeparator !== undefined) {
    if (!body) return `${block}${bodySeparator}`
    // A frontmatter-only file gains its first body: the fence still needs its
    // own line, so fall back to the canonical blank line.
    const separator = bodySeparator === '' ? `${lineEnding}${lineEnding}` : bodySeparator
    return `${block}${separator}${body}`
  }

  const normalizedBody = body.replace(/^\r?\n+/, '')
  if (!normalizedBody) return block
  return `${block}${lineEnding}${lineEnding}${normalizedBody}`
}

/**
 * Set or delete top-level YAML fields in place. Comments, key order, quoting
 * and every untouched node survive; only the named pairs change. `undefined`
 * deletes a key. Throws when the existing YAML cannot be parsed, so callers
 * never overwrite text they could not read.
 */
export function patchYamlFields(
  frontmatterRaw: string | null,
  updates: Record<string, unknown>
): string {
  const doc = parseDocument(frontmatterRaw ?? '')
  if (doc.errors.length > 0) {
    throw new Error(`Invalid frontmatter: ${doc.errors.map((e) => e.message).join('; ')}`)
  }
  if (doc.contents !== null && !isMap(doc.contents)) {
    throw new Error('Frontmatter is not a key/value map')
  }

  for (const [key, value] of Object.entries(updates)) {
    if (value === undefined) {
      doc.delete(key)
      continue
    }
    const map = doc.contents
    const pair = isMap(map)
      ? map.items.find((item) => isScalar(item.key) && String(item.key.value) === key)
      : undefined
    if (pair && isScalar(pair.value) && isScalar(doc.createNode(value))) {
      // Keep the scalar node so its comment survives; only the value changes.
      pair.value.value = value
      continue
    }
    doc.set(key, value)
  }

  const text = doc.toString({ lineWidth: 0, flowCollectionPadding: false }).replace(/\n$/, '')
  return withLineEnding(text, detectLineEnding(frontmatterRaw ?? ''))
}

/** The yaml library always emits LF; keep a CRLF file CRLF. */
export function withLineEnding(text: string, lineEnding: LineEnding): string {
  const lf = text.replace(/\r\n/g, '\n')
  return lineEnding === '\r\n' ? lf.replace(/\n/g, '\r\n') : lf
}

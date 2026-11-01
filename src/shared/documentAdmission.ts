/** Limits bound editor work, rather than the size of the file on disk alone. */
export const MARKDOWN_LIMITS = {
  bytes: 2 * 1024 * 1024,
  blocks: 4000,
  lines: 20_000,
  markup: 16_000,
  codeCharacters: 128 * 1024,
  tableCells: 10_000,
  documentNodes: 12_000,
  restoredBytes: 16 * 1024 * 1024,
  concurrentReads: 4,
  queuedReads: 64
} as const

export interface MarkdownAdmissionFailure {
  code:
    | 'bytes'
    | 'blocks'
    | 'lines'
    | 'markup'
    | 'code'
    | 'table-cells'
    | 'document-nodes'
    | 'restore-budget'
    | 'read-capacity'
  limit: number
}

export function describeMarkdownAdmissionFailure(issue: MarkdownAdmissionFailure): string {
  if (issue.code === 'bytes')
    return 'This note exceeds the 2 MiB editing limit. Open it in another app.'
  if (issue.code === 'restore-budget')
    return 'This note was not loaded because the restored notes reached the memory budget. Close and reopen it to load it individually.'
  if (issue.code === 'read-capacity')
    return 'Too many notes are opening. Close and reopen this note to try again.'
  return 'This note exceeds the supported editing complexity. Open it in another app.'
}

/** A bounded lexical check runs before Markdown/HTML parsing and syntax highlighting. */
export function assessMarkdownContent(
  content: string,
  byteLength = new TextEncoder().encode(content).byteLength
): MarkdownAdmissionFailure | null {
  if (byteLength > MARKDOWN_LIMITS.bytes) return { code: 'bytes', limit: MARKDOWN_LIMITS.bytes }
  let blocks = 0
  let lines = 0
  let markup = 0
  let cells = 0
  let codeCharacters = 0
  let fence: { character: string; length: number } | null = null
  let previousBlank = true
  let offset = 0
  while (offset < content.length) {
    const end = content.indexOf('\n', offset)
    const line = content.slice(offset, end === -1 ? content.length : end)
    offset = end === -1 ? content.length : end + 1
    if (++lines > MARKDOWN_LIMITS.lines) return { code: 'lines', limit: MARKDOWN_LIMITS.lines }
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (!fence && marker) fence = { character: marker[0], length: marker.length }
    else if (fence) {
      const closing = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line)?.[1]
      if (closing?.[0] === fence.character && closing.length >= fence.length) fence = null
      codeCharacters += line.length + 1
      if (codeCharacters > MARKDOWN_LIMITS.codeCharacters)
        return { code: 'code', limit: MARKDOWN_LIMITS.codeCharacters }
    }
    const blank = line.trim().length === 0
    if (!blank && (previousBlank || /^\s{0,3}(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\|)/.test(line))) {
      if (++blocks > MARKDOWN_LIMITS.blocks)
        return { code: 'blocks', limit: MARKDOWN_LIMITS.blocks }
    }
    previousBlank = blank
    if (!fence)
      for (const character of line) {
        if (character === '<' || character === '[' || character === '*' || character === '`')
          markup++
        if (character === '|') cells++
        if (markup > MARKDOWN_LIMITS.markup)
          return { code: 'markup', limit: MARKDOWN_LIMITS.markup }
        if (cells > MARKDOWN_LIMITS.tableCells)
          return { code: 'table-cells', limit: MARKDOWN_LIMITS.tableCells }
      }
  }
  return null
}

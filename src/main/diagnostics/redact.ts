// Pure, electron-free helpers for the whiteout diagnostics log. Kept separate so
// the redaction and bounding rules can be unit tested without the Electron app.

export const MAX_RECORD_BYTES = 4 * 1024
export const MAX_MESSAGE_CHARS = 1000
export const MAX_STACK_CHARS = 2000

/** Reduce an absolute path to its basename; never log full locations. */
export function redactPath(value: string): string {
  const cleaned = value.replace(/\\/g, '/')
  const base = cleaned.slice(cleaned.lastIndexOf('/') + 1)
  return base || '(root)'
}

/**
 * Scrub free-form text of absolute paths and data URIs, then truncate. Defense
 * in depth: error messages and stacks can embed file locations or inlined
 * base64 image sources from the document body.
 */
export function scrubText(value: string, limit: number): string {
  let scrubbed = value
    .slice(0, MAX_STACK_CHARS * 2)
    .replace(/data:[^\s"')]+/gi, 'data:<redacted>')
    .replace(/file:\/\/\S+/gi, (match) => `file://.../${redactPath(match)}`)
    .replace(/(^|[\s(])(\/[^\s:)'"]+)/g, (_m, lead, path) => `${lead}/.../${redactPath(path)}`)
    .replace(/[A-Za-z]:\\[^\s:)'"]+/g, (match) => `...\\${redactPath(match)}`)
  if (scrubbed.length > limit) scrubbed = scrubbed.slice(0, limit) + '…'
  return scrubbed
}

/** Recursively sanitize a record value based on its key. */
export function sanitizeValue(key: string, value: unknown, depth = 0): unknown {
  if (depth > 5) return '<depth-limit>'
  if (/^(body|content|bytes|dataBase64)$/i.test(key)) return '<omitted>'
  if (typeof value === 'string') {
    if (key === 'filePath' || key === 'path' || key === 'url') return redactPath(value)
    if (key === 'message' || key === 'rejection' || key === 'reason')
      return scrubText(value, MAX_MESSAGE_CHARS)
    if (key === 'stack' || key === 'componentStack') return scrubText(value, MAX_STACK_CHARS)
    return scrubText(value, MAX_MESSAGE_CHARS)
  }
  if (Array.isArray(value))
    return value.slice(0, 32).map((item) => sanitizeValue(key, item, depth + 1))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value).slice(0, 32)) out[k] = sanitizeValue(k, v, depth + 1)
    return out
  }
  return value
}

export interface ShapedRecord {
  line: string
  record: Record<string, unknown>
}

/**
 * Produce the JSONL line for a record: sanitize, then cap total size, preserving
 * the identifying fields when the remainder is oversized.
 */
export function shapeRecord(input: Record<string, unknown>, time: string): ShapedRecord {
  const sanitized = sanitizeValue('', { ...input, time }) as Record<string, unknown>
  const shortened = Object.values(input).some(
    (value) => typeof value === 'string' && value.length > MAX_STACK_CHARS
  )
  if (shortened) sanitized.truncated = true
  let line = JSON.stringify(sanitized)
  if (new TextEncoder().encode(line).byteLength > MAX_RECORD_BYTES) {
    const compact = {
      category: sanitized.category,
      windowId: sanitized.windowId ?? null,
      sessionId: sanitized.sessionId ?? null,
      truncated: true,
      time
    }
    line = JSON.stringify(compact)
    return { line, record: compact }
  }
  return { line, record: sanitized }
}

/** Token-bucket rate limiter state and step, used by the logger. */
export interface RateState {
  tokens: number
  lastRefill: number
}

export function refill(state: RateState, now: number, ratePerSecond: number, burst: number): void {
  const elapsed = (now - state.lastRefill) / 1000
  if (elapsed <= 0) return
  state.tokens = Math.min(burst, state.tokens + elapsed * ratePerSecond)
  state.lastRefill = now
}

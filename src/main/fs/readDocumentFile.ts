import { open, stat } from 'fs/promises'
import type { Stats } from 'fs'
import type { ReadFileResult } from '../../shared/types'
import { assessMarkdownContent, MARKDOWN_LIMITS } from '../../shared/documentAdmission'
import { createBaseline } from './safeWrite'

function unchanged(before: Stats, after: Stats): boolean {
  return (
    before.dev === after.dev &&
    before.ino === after.ino &&
    before.size === after.size &&
    before.mtimeMs === after.mtimeMs &&
    before.ctimeMs === after.ctimeMs
  )
}

/** The descriptor and actual bytes are bounded even if the file grows after stat. */
async function performRead(filePath: string, mime: string | null): Promise<ReadFileResult> {
  const handle = await open(filePath, 'r')
  try {
    const before = await handle.stat()
    if (!before.isFile()) return { success: false, error: 'Not a file' }
    const blocked = (
      size: number,
      reason: Extract<ReadFileResult, { kind: 'blocked' }>['reason']
    ): ReadFileResult => ({
      success: true,
      kind: 'blocked',
      filePath,
      size,
      mime,
      isBinary: false,
      reason
    })
    if (before.size > MARKDOWN_LIMITS.bytes)
      return blocked(before.size, { code: 'bytes', limit: MARKDOWN_LIMITS.bytes })
    const buffer = Buffer.alloc(Math.min(before.size + 1, MARKDOWN_LIMITS.bytes + 1))
    let length = 0
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length)
      if (bytesRead === 0) break
      length += bytesRead
    }
    const after = await handle.stat()
    if (length > MARKDOWN_LIMITS.bytes || after.size > MARKDOWN_LIMITS.bytes)
      return blocked(Math.max(length, after.size), { code: 'bytes', limit: MARKDOWN_LIMITS.bytes })
    const atPath = await stat(filePath)
    if (!unchanged(before, after) || !unchanged(after, atPath) || length !== after.size)
      return {
        success: false,
        error: 'The file changed while it was being read. Try opening it again.'
      }
    const bytes = buffer.subarray(0, length)
    if (bytes.subarray(0, 2048).includes(0))
      return { success: true, kind: 'unsupported', filePath, size: length, mime, isBinary: true }
    const content = bytes.toString('utf-8')
    const reason = assessMarkdownContent(content, length)
    if (reason) return blocked(length, reason)
    const baseline = createBaseline(bytes, after)
    if (/\.md$/i.test(filePath))
      return {
        success: true,
        kind: 'markdown',
        filePath,
        content,
        size: length,
        mime: 'text/markdown',
        isBinary: false,
        baseline
      }
    return {
      success: true,
      kind: 'text',
      filePath,
      content,
      size: length,
      mime,
      isBinary: false,
      baseline
    }
  } finally {
    await handle.close()
  }
}

let activeReads = 0
const readQueue: Array<() => void> = []

/** All windows share one bounded queue; rejected jobs remain visible as blocked tabs. */
export async function readDocumentFile(
  filePath: string,
  mime: string | null,
  authorize: () => void = () => {}
): Promise<ReadFileResult> {
  if (
    activeReads >= MARKDOWN_LIMITS.concurrentReads &&
    readQueue.length >= MARKDOWN_LIMITS.queuedReads
  ) {
    const stats = await stat(filePath)
    return {
      success: true,
      kind: 'blocked',
      filePath,
      size: stats.size,
      mime,
      isBinary: false,
      reason: { code: 'read-capacity', limit: MARKDOWN_LIMITS.queuedReads }
    }
  }
  return new Promise<ReadFileResult>((resolve, reject) => {
    const start = (): void => {
      activeReads++
      void Promise.resolve()
        .then(() => {
          authorize()
          return performRead(filePath, mime)
        })
        .then(resolve, reject)
        .finally(() => {
          activeReads--
          readQueue.shift()?.()
        })
    }
    if (activeReads < MARKDOWN_LIMITS.concurrentReads) start()
    else readQueue.push(start)
  })
}

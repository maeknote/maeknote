// Bounded, redacting diagnostics log for whiteout investigation.
//
// Writes newline-delimited JSON records to `<userData>/diagnostics/whiteout.log`
// with size-based rotation (one `.1` backup). Captures renderer error/rejection
// signatures, main-frame load failures, renderer process termination,
// child-process gone, (un)responsive transitions, and the last document format /
// byte count — each tied to a window and session id.
//
// Side-effect safety (see whiteout-architecture-review.md): no document body,
// base64, or full absolute paths are written; appends are rate-limited and
// size-capped so an error storm cannot stall the app; a logging failure is
// reported once and never recurses back into this logger; rotation bounds size.

import { app } from 'electron'
import { appendFile, mkdir, rename, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { refill, shapeRecord, type RateState } from './redact'

const MAX_FILE_BYTES = 512 * 1024
const RATE_PER_SECOND = 20
const BURST = 60

export interface DiagnosticsRecordInput {
  category: string
  windowId?: number | null
  sessionId?: string | null
  [key: string]: unknown
}

let logDirectory: string | null = null
let logFile: string | null = null
let writing: Promise<void> = Promise.resolve()
const rate: RateState = { tokens: BURST, lastRefill: Date.now() }
let droppedSinceLastWrite = 0
let loggingDisabled = false
let pendingWrites = 0
const MAX_PENDING_WRITES = 100

function ensurePaths(): { dir: string; file: string } {
  if (!logDirectory || !logFile) {
    logDirectory = join(app.getPath('userData'), 'diagnostics')
    logFile = join(logDirectory, 'whiteout.log')
  }
  return { dir: logDirectory, file: logFile }
}

async function rotateIfNeeded(dir: string, file: string): Promise<void> {
  try {
    const info = await stat(file)
    if (info.size < MAX_FILE_BYTES) return
    await rename(file, join(dir, 'whiteout.log.1')).catch(() => {})
  } catch {
    // Missing file is fine; it is created on append.
  }
}

/**
 * Append a diagnostics record. Best-effort and non-blocking: callers never await
 * and a failure never propagates to the app or recurses into this logger.
 */
export function logDiagnostic(input: DiagnosticsRecordInput): void {
  if (loggingDisabled) return
  if (pendingWrites >= MAX_PENDING_WRITES) {
    droppedSinceLastWrite++
    return
  }
  refill(rate, Date.now(), RATE_PER_SECOND, BURST)
  if (rate.tokens < 1) {
    droppedSinceLastWrite++
    return
  }
  rate.tokens -= 1

  const { line } = shapeRecord(
    { ...input, dropped: droppedSinceLastWrite || undefined },
    new Date().toISOString()
  )
  droppedSinceLastWrite = 0

  pendingWrites++
  writing = writing.then(async () => {
    try {
      if (loggingDisabled) return
      const { dir, file } = ensurePaths()
      await mkdir(dir, { recursive: true })
      await rotateIfNeeded(dir, file)
      await appendFile(file, line + '\n', 'utf8')
    } catch (error) {
      loggingDisabled = true
      console.error('[diagnostics] disabled after write failure:', error)
    } finally {
      pendingWrites--
    }
  })
}

/** Test/shutdown helper: resolve once the queued append settles. */
export function flushDiagnostics(): Promise<void> {
  return writing
}

import type { DiagnosticsRecordRequest } from '@shared/types'

// Renderer-side diagnostics client. Forwards error/rejection/boundary records to
// the main process JSONL log (which redacts and rate-limits). A light local
// de-dup prevents an error storm from flooding the IPC channel.

const RECENT_WINDOW_MS = 1000
const recent = new Map<string, number>()

function send(record: DiagnosticsRecordRequest): void {
  try {
    window.api?.recordDiagnostic?.(record)
  } catch {
    // Diagnostics must never break the app.
  }
}

function signatureOf(record: DiagnosticsRecordRequest): string {
  return `${record.category}:${record.view ?? ''}:${record.message ?? record.stack ?? ''}`.slice(
    0,
    200
  )
}

/** Record a diagnostics event, dropping exact repeats within a short window. */
export function recordDiagnostic(record: DiagnosticsRecordRequest): void {
  const now = Date.now()
  const signature = signatureOf(record)
  const last = recent.get(signature)
  if (last !== undefined && now - last < RECENT_WINDOW_MS) return
  recent.set(signature, now)
  // Bound the de-dup map.
  if (recent.size > 200) {
    for (const [key, time] of recent) if (now - time > RECENT_WINDOW_MS) recent.delete(key)
    while (recent.size > 200) {
      const first = recent.keys().next()
      if (first.done) break
      recent.delete(first.value)
    }
  }
  send(record)
}

let installed = false

function errorSignature(error: unknown): { message: string; stack?: string } {
  if (!(error instanceof Error)) return { message: 'Non-Error failure' }
  return {
    message: error.name.slice(0, 80),
    // Error messages can quote document content. Keep executable frames only.
    stack: error.stack
      ?.split('\n')
      .filter((line) => /^\s*at\s/.test(line))
      .slice(0, 12)
      .join('\n')
  }
}

/**
 * Install global `error` and `unhandledrejection` listeners. These capture the
 * asynchronous failures (promise callbacks, IPC listeners, timers) that an
 * ErrorBoundary cannot. They only record; they do not swallow or auto-reload.
 */
export function installGlobalDiagnostics(): void {
  if (installed) return
  installed = true
  window.addEventListener('error', (event) => {
    recordDiagnostic({
      category: 'renderer-error',
      ...errorSignature(event.error)
    })
  })
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason
    recordDiagnostic({
      category: 'renderer-rejection',
      ...errorSignature(reason)
    })
  })
}

/** Record that a document was opened, used to tag later crash diagnostics. */
export function recordDocumentOpened(format: string, byteCount: number): void {
  send({ category: 'document-opened', format, byteCount })
}

/** Record a view boundary catch. */
export function recordViewFault(view: string, error: Error, componentStack?: string): void {
  recordDiagnostic({
    category: 'view-boundary',
    view,
    ...errorSignature(error),
    componentStack
  })
}

/** Record an async loader/parser failure surfaced as a local error state. */
export function recordAsyncLoadError(view: string, error: unknown): void {
  recordDiagnostic({
    category: 'async-load-error',
    view,
    ...errorSignature(error)
  })
}

/** Record how long a workspace open took: until the tree is in, or until saved tabs are back. */
export function recordWorkspaceOpen(timing: {
  treeMs?: number
  tabsMs?: number
  entries?: number
  tabsFirst: boolean
}): void {
  send({ category: 'workspace-open', ...timing })
}

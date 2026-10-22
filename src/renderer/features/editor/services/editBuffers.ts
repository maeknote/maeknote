// Edit buffers: input that lives in component state before it reaches the tab
// store (a property key being typed, a number not yet blurred, a list item
// not yet entered). Saving, closing, renaming and switching workspaces flush
// them first so the last thing the user typed is what gets written.
//
// Keyed by the tab's runtime session id, which survives a rename, so a buffer
// registered before a rename still belongs to the same document afterwards.

export interface EditBuffer {
  /** Commit the pending input into the tab store. Safe when nothing is pending. */
  flush: () => void | Promise<void>
  /** Drop the pending input without committing it. */
  discard: () => void
  hasPending: () => boolean
}

const buffers = new Map<string, Set<EditBuffer>>()

/** Register a buffer for a session. Returns the unregister function. */
export function registerEditBuffer(sessionId: string, buffer: EditBuffer): () => void {
  let set = buffers.get(sessionId)
  if (!set) {
    set = new Set()
    buffers.set(sessionId, set)
  }
  set.add(buffer)
  return () => {
    const current = buffers.get(sessionId)
    if (!current) return
    current.delete(buffer)
    if (current.size === 0) buffers.delete(sessionId)
  }
}

export async function flushEditBuffers(sessionId: string): Promise<void> {
  const set = buffers.get(sessionId)
  if (!set) return
  for (const buffer of [...set]) {
    if (buffer.hasPending()) await buffer.flush()
  }
}

export function discardEditBuffers(sessionId: string): void {
  const set = buffers.get(sessionId)
  if (!set) return
  for (const buffer of [...set]) buffer.discard()
}

export function hasPendingEdits(sessionId: string): boolean {
  const set = buffers.get(sessionId)
  if (!set) return false
  for (const buffer of set) if (buffer.hasPending()) return true
  return false
}

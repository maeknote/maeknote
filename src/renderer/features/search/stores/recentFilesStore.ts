import { create } from 'zustand'
import type { RecentFileEntry, RecentFilesData } from '@shared/types'
import { applyRecentFileOps, type RecentFileOp } from '@shared/workspaceMetadata'

const SAVE_DEBOUNCE_MS = 500
const HALF_LIFE_DAYS = 30
const LN2 = Math.log(2)
const MS_PER_DAY = 24 * 60 * 60 * 1000

export function recencyScoreFor(
  entry: RecentFileEntry | undefined,
  now: number = Date.now()
): number {
  if (!entry) return 0
  const daysSince = Math.max(0, (now - entry.lastOpenedAt) / MS_PER_DAY)
  return entry.openCount * Math.exp((-LN2 * daysSince) / HALF_LIFE_DAYS)
}

export function topRecentsFrom(
  entries: Record<string, RecentFileEntry>,
  limit: number,
  now: number = Date.now()
): Array<{ fileId: string; score: number }> {
  const scored: Array<{ fileId: string; score: number }> = []
  for (const fileId of Object.keys(entries)) {
    const score = recencyScoreFor(entries[fileId], now)
    if (score > 0) scored.push({ fileId, score })
  }
  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, limit)
}

interface RecentFilesState {
  workspacePath: string | null
  entries: Record<string, RecentFileEntry>
  hydrate: (workspacePath: string, data: RecentFilesData | null) => void
  clear: () => void
  recordOpen: (fileId: string) => void
  /**
   * Drops recents that are not in `existingIds`. Recents inside `unreadFolders`
   * (folders the tree has not read yet) are kept: absent is not missing there.
   */
  pruneMissing: (existingIds: Set<string>, unreadFolders?: readonly string[]) => void
}

// Operations not yet sent. The main process merges them into the shared file
// and returns the result, so opens recorded by other windows are kept.
let pendingOps: RecentFileOp[] = []
let saveTimer: ReturnType<typeof setTimeout> | null = null

function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void flushRecentFileOps(), SAVE_DEBOUNCE_MS)
}

async function flushRecentFileOps(): Promise<void> {
  saveTimer = null
  const { workspacePath } = useRecentFilesStore.getState()
  const ops = pendingOps
  pendingOps = []
  if (!workspacePath || ops.length === 0) return
  try {
    const result = await window.api.applyRecentFileOps(workspacePath, ops)
    if (!result.success) throw new Error(result.error)
    const state = useRecentFilesStore.getState()
    if (state.workspacePath !== workspacePath) return
    // Merged file + anything recorded while the request was in flight.
    useRecentFilesStore.setState({ entries: applyRecentFileOps(result.data, pendingOps).entries })
  } catch (err) {
    console.error('[recentFiles] save failed', err)
  }
}

function enqueue(op: RecentFileOp): void {
  pendingOps.push(op)
  scheduleSave()
}

export const useRecentFilesStore = create<RecentFilesState>((set, get) => ({
  workspacePath: null,
  entries: {},

  hydrate: (workspacePath, data) => {
    set({
      workspacePath,
      entries: data?.entries ?? {}
    })
  },

  clear: () => {
    if (saveTimer) clearTimeout(saveTimer)
    // Send what the old workspace still owes before forgetting it; the flush
    // captures the workspace path and ops synchronously.
    void flushRecentFileOps()
    set({ workspacePath: null, entries: {} })
  },

  recordOpen: (fileId) => {
    const op: RecentFileOp = { type: 'open', fileId, at: Date.now() }
    set((state) => ({
      entries: applyRecentFileOps({ version: 1, entries: state.entries }, [op]).entries
    }))
    if (get().workspacePath) enqueue(op)
  },

  pruneMissing: (existingIds, unreadFolders = []) => {
    const missing = Object.keys(get().entries).filter(
      (id) => !existingIds.has(id) && !unreadFolders.some((folder) => id.startsWith(`${folder}/`))
    )
    if (missing.length === 0) return
    const op: RecentFileOp = { type: 'remove', fileIds: missing }
    set((state) => ({
      entries: applyRecentFileOps({ version: 1, entries: state.entries }, [op]).entries
    }))
    if (get().workspacePath) enqueue(op)
  }
}))

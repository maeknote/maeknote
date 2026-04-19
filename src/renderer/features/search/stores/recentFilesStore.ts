import { create } from 'zustand'
import type { RecentFileEntry, RecentFilesData } from '@shared/types'

const RECENT_FILES_VERSION = 1
const SAVE_DEBOUNCE_MS = 500
const OPEN_COUNT_CAP = 50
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
  pruneMissing: (existingIds: Set<string>) => void
}

let saveTimer: ReturnType<typeof setTimeout> | null = null

function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    const { workspacePath, entries } = useRecentFilesStore.getState()
    if (!workspacePath) return
    const data: RecentFilesData = { version: RECENT_FILES_VERSION, entries }
    void window.api.saveRecentFiles(workspacePath, data).catch((err) => {
      console.error('[recentFiles] save failed', err)
    })
  }, SAVE_DEBOUNCE_MS)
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
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    set({ workspacePath: null, entries: {} })
  },

  recordOpen: (fileId) => {
    const now = Date.now()
    set((state) => {
      const prev = state.entries[fileId]
      const openCount = Math.min((prev?.openCount ?? 0) + 1, OPEN_COUNT_CAP)
      return {
        entries: {
          ...state.entries,
          [fileId]: { lastOpenedAt: now, openCount }
        }
      }
    })
    scheduleSave()
  },

  pruneMissing: (existingIds) => {
    set((state) => {
      let changed = false
      const next: Record<string, RecentFileEntry> = {}
      for (const [id, entry] of Object.entries(state.entries)) {
        if (existingIds.has(id)) {
          next[id] = entry
        } else {
          changed = true
        }
      }
      if (!changed) return state
      return { entries: next }
    })
    if (get().workspacePath) scheduleSave()
  }
}))

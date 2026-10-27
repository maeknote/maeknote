// Favorites Store - per-workspace sidebar favorites
//
// Persisted in `<workspace>/.maek/favorites.json` as workspace-relative paths
// in display order. Any tree item can be a favorite: notes and other files,
// folders, and databases. Entries whose target is missing from the current
// tree are kept on disk (the file may come back) and simply not shown.
// Other windows on the same workspace are notified through a BroadcastChannel.

import { create } from 'zustand'
import type { FavoritesData } from '@shared/types'
import { toWorkspaceRelativeFolderPath } from '../utils/folderAppearance'

const FAVORITES_VERSION = 1
const CHANNEL_NAME = 'maek-favorites'

interface FavoritesState {
  workspacePath: string | null
  /** Workspace-relative paths in display order. */
  items: string[]
  isLoaded: boolean
  load: (workspacePath: string) => Promise<void>
  clear: () => void
  toggle: (absolutePath: string) => Promise<boolean>
  remove: (absolutePath: string) => Promise<boolean>
  /**
   * Adds paths (or moves existing favorites) right before `beforePath`, or at
   * the end when it is null. Used by dropping tree items onto Favorites.
   */
  insert: (absolutePaths: string[], beforePath: string | null) => Promise<boolean>
  /** Moves a favorite right before another one, or to the end when `beforePath` is null. */
  move: (absolutePath: string, beforePath: string | null) => Promise<boolean>
  rebasePath: (oldPath: string, newPath: string) => Promise<void>
  removePath: (absolutePath: string) => Promise<void>
}

type BroadcastMessage = { workspacePath: string; items: string[] }

let channel: BroadcastChannel | null = null
function getChannel(): BroadcastChannel | null {
  if (channel || typeof BroadcastChannel === 'undefined') return channel
  channel = new BroadcastChannel(CHANNEL_NAME)
  channel.onmessage = (event: MessageEvent<BroadcastMessage>) => {
    const { workspacePath, items } = event.data ?? {}
    if (workspacePath && workspacePath === useFavoritesStore.getState().workspacePath) {
      useFavoritesStore.setState({ items })
    }
  }
  return channel
}

function toRelative(workspacePath: string, absolutePath: string): string | null {
  const relative = toWorkspaceRelativeFolderPath(workspacePath, absolutePath)
  // The workspace root itself is not a favorite.
  return relative ? relative : null
}

/** Optimistic write: apply, persist, roll back on failure. */
async function commit(previous: string[], next: string[]): Promise<boolean> {
  const { workspacePath } = useFavoritesStore.getState()
  if (!workspacePath) return false
  useFavoritesStore.setState({ items: next })
  const data: FavoritesData = { version: FAVORITES_VERSION, items: next }
  const result = await window.api.saveFavorites(workspacePath, data)
  if (!result.success) {
    if (useFavoritesStore.getState().workspacePath === workspacePath) {
      useFavoritesStore.setState({ items: previous })
    }
    return false
  }
  getChannel()?.postMessage({ workspacePath, items: next } satisfies BroadcastMessage)
  return true
}

function isSameOrInside(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`)
}

export const useFavoritesStore = create<FavoritesState>()((set, get) => ({
  workspacePath: null,
  items: [],
  isLoaded: false,

  load: async (workspacePath) => {
    getChannel()
    set({ workspacePath, items: [], isLoaded: false })
    const result = await window.api.loadFavorites(workspacePath)
    if (get().workspacePath !== workspacePath) return
    set({ items: result.success ? result.data.items : [], isLoaded: true })
  },

  clear: () => set({ workspacePath: null, items: [], isLoaded: false }),

  toggle: async (absolutePath) => {
    const { workspacePath, items } = get()
    if (!workspacePath) return false
    const relative = toRelative(workspacePath, absolutePath)
    if (relative === null) return false
    const next = items.includes(relative)
      ? items.filter((item) => item !== relative)
      : [...items, relative]
    return commit(items, next)
  },

  remove: async (absolutePath) => {
    const { workspacePath, items } = get()
    if (!workspacePath) return false
    const relative = toRelative(workspacePath, absolutePath)
    if (relative === null || !items.includes(relative)) return false
    return commit(
      items,
      items.filter((item) => item !== relative)
    )
  },

  insert: async (absolutePaths, beforePath) => {
    const { workspacePath, items } = get()
    if (!workspacePath) return false
    const moving = Array.from(
      new Set(
        absolutePaths
          .map((path) => toRelative(workspacePath, path))
          .filter((path): path is string => path !== null)
      )
    )
    if (moving.length === 0) return false
    const beforeRelative = beforePath ? toRelative(workspacePath, beforePath) : null
    const found = beforeRelative === null ? -1 : items.indexOf(beforeRelative)
    const slot = found === -1 ? items.length : found
    // The slot in `items` minus the moving favorites that sat above it.
    const at = slot - items.slice(0, slot).filter((item) => moving.includes(item)).length
    const rest = items.filter((item) => !moving.includes(item))
    const next = [...rest.slice(0, at), ...moving, ...rest.slice(at)]
    if (next.length === items.length && next.every((item, index) => item === items[index]))
      return true
    return commit(items, next)
  },

  move: async (absolutePath, beforePath) => {
    const { workspacePath, items } = get()
    if (!workspacePath) return false
    const relative = toRelative(workspacePath, absolutePath)
    if (relative === null || !items.includes(relative)) return false
    const beforeRelative = beforePath ? toRelative(workspacePath, beforePath) : null
    if (beforeRelative === relative) return true
    const rest = items.filter((item) => item !== relative)
    const found = beforeRelative === null ? -1 : rest.indexOf(beforeRelative)
    const at = found === -1 ? rest.length : found
    const next = [...rest.slice(0, at), relative, ...rest.slice(at)]
    if (next.every((item, index) => item === items[index])) return true
    return commit(items, next)
  },

  // Rename/move: keep favorites on the item and on anything inside a moved folder.
  rebasePath: async (oldPath, newPath) => {
    const { workspacePath, items } = get()
    if (!workspacePath) return
    const oldRel = toRelative(workspacePath, oldPath)
    const newRel = toRelative(workspacePath, newPath)
    if (oldRel === null || newRel === null || oldRel === newRel) return
    if (!items.some((item) => isSameOrInside(item, oldRel))) return
    const next = items.map((item) =>
      isSameOrInside(item, oldRel) ? `${newRel}${item.slice(oldRel.length)}` : item
    )
    await commit(items, Array.from(new Set(next)))
  },

  // Deleted in the app: drop the item and anything that lived inside it.
  removePath: async (absolutePath) => {
    const { workspacePath, items } = get()
    if (!workspacePath) return
    const relative = toRelative(workspacePath, absolutePath)
    if (relative === null) return
    const next = items.filter((item) => !isSameOrInside(item, relative))
    if (next.length === items.length) return
    await commit(items, next)
  }
}))

/** Whether the absolute path is a favorite in the current workspace. */
export function useIsFavorite(absolutePath: string | null | undefined): boolean {
  return useFavoritesStore((s) => {
    if (!absolutePath || !s.workspacePath) return false
    const relative = toRelative(s.workspacePath, absolutePath)
    return relative !== null && s.items.includes(relative)
  })
}

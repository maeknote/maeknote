// Collapsed headings per note, kept independently of open tabs.
//
// Folding is a property of the note, not of a tab: it survives closing the
// tab, reopening the file, rename/move, and is shared (by merge) between
// windows. State is persisted in `.maek/editor-state.json`, keyed by the
// workspace-relative path, and written as small patches that the main
// process merges, so two windows never overwrite each other's folds.

import { create } from 'zustand'
import type { CollapsedHeadingsPatch, EditorStateData } from '@shared/workspaceMetadata'

const PERSIST_DEBOUNCE_MS = 300

interface HeadingCollapseState {
  rootPath: string | null
  /** Absolute note path → collapsed heading keys. */
  collapsedByPath: Record<string, string[]>
  /** Bumped when persisted state arrives, so mounted editors can restore. */
  hydrationVersion: number
  hydrate: (rootPath: string | null, data: EditorStateData | null) => void
  setCollapsed: (path: string, keys: string[]) => void
  getCollapsed: (path: string) => string[]
  /** A note or folder moved: carry its folds to the new path(s). */
  movePath: (oldPrefix: string, newPrefix: string) => void
  /** A note or folder was deleted: drop its folds. */
  forgetPath: (prefix: string) => void
  /** Patch written by another window. */
  applyRemotePatch: (rootPath: string, patch: CollapsedHeadingsPatch) => void
}

const pending = new Map<string, string[] | null>()
let pendingRoot: string | null = null
let persistTimer: ReturnType<typeof setTimeout> | null = null

function toRelative(rootPath: string, path: string): string | null {
  return path.startsWith(`${rootPath}/`) ? path.slice(rootPath.length + 1) : null
}

function isUnder(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`)
}

function sameKeys(a: string[] | undefined, b: string[]): boolean {
  const left = a ?? []
  return left.length === b.length && left.every((key, index) => key === b[index])
}

/** Send queued fold changes now (window closing, workspace switching). */
export function flushHeadingCollapseState(): void {
  if (persistTimer) clearTimeout(persistTimer)
  persistTimer = null
  const rootPath = pendingRoot
  if (!rootPath || pending.size === 0) return
  const patch: CollapsedHeadingsPatch = Object.fromEntries(pending)
  pending.clear()
  void window.api.patchEditorState(rootPath, patch).then((result) => {
    if (!result.success) console.error('[headingCollapse] save failed:', result.error)
  })
}

function queuePersist(
  rootPath: string | null,
  absolutePatch: Record<string, string[] | null>
): void {
  if (!rootPath) return
  if (pendingRoot !== rootPath) flushHeadingCollapseState()
  pendingRoot = rootPath
  for (const [path, keys] of Object.entries(absolutePatch)) {
    const relative = toRelative(rootPath, path)
    if (relative) pending.set(relative, keys && keys.length > 0 ? keys : null)
  }
  if (persistTimer) clearTimeout(persistTimer)
  persistTimer = setTimeout(flushHeadingCollapseState, PERSIST_DEBOUNCE_MS)
}

export const useHeadingCollapseStore = create<HeadingCollapseState>((set, get) => ({
  rootPath: null,
  collapsedByPath: {},
  hydrationVersion: 0,

  hydrate: (rootPath, data) => {
    if (get().rootPath !== rootPath) flushHeadingCollapseState()
    const collapsedByPath: Record<string, string[]> = {}
    if (rootPath && data) {
      for (const [relative, keys] of Object.entries(data.collapsedHeadings)) {
        collapsedByPath[`${rootPath}/${relative}`] = keys
      }
    }
    set((state) => ({ rootPath, collapsedByPath, hydrationVersion: state.hydrationVersion + 1 }))
  },

  setCollapsed: (path, keys) => {
    const state = get()
    if (sameKeys(state.collapsedByPath[path], keys)) return
    const collapsedByPath = { ...state.collapsedByPath }
    if (keys.length > 0) collapsedByPath[path] = keys
    else delete collapsedByPath[path]
    set({ collapsedByPath })
    queuePersist(state.rootPath, { [path]: keys })
  },

  getCollapsed: (path) => get().collapsedByPath[path] ?? [],

  movePath: (oldPrefix, newPrefix) => {
    if (oldPrefix === newPrefix) return
    const state = get()
    const collapsedByPath = { ...state.collapsedByPath }
    const patch: Record<string, string[] | null> = {}
    for (const [path, keys] of Object.entries(state.collapsedByPath)) {
      if (!isUnder(path, oldPrefix)) continue
      const moved = newPrefix + path.slice(oldPrefix.length)
      delete collapsedByPath[path]
      collapsedByPath[moved] = keys
      patch[path] = null
      patch[moved] = keys
    }
    if (Object.keys(patch).length === 0) return
    set({ collapsedByPath })
    queuePersist(state.rootPath, patch)
  },

  forgetPath: (prefix) => {
    const state = get()
    const collapsedByPath = { ...state.collapsedByPath }
    const patch: Record<string, null> = {}
    for (const path of Object.keys(state.collapsedByPath)) {
      if (!isUnder(path, prefix)) continue
      delete collapsedByPath[path]
      patch[path] = null
    }
    if (Object.keys(patch).length === 0) return
    set({ collapsedByPath })
    queuePersist(state.rootPath, patch)
  },

  applyRemotePatch: (rootPath, patch) => {
    if (get().rootPath !== rootPath) return
    set((state) => {
      const collapsedByPath = { ...state.collapsedByPath }
      for (const [relative, keys] of Object.entries(patch)) {
        // A local change not yet sent is newer than the remote one.
        if (pendingRoot === rootPath && pending.has(relative)) continue
        const path = `${rootPath}/${relative}`
        if (keys && keys.length > 0) collapsedByPath[path] = keys
        else delete collapsedByPath[path]
      }
      return { collapsedByPath }
    })
  }
}))

/** Load the workspace's persisted folds (call before restoring tabs). */
export async function loadHeadingCollapseState(rootPath: string): Promise<void> {
  const data = await window.api.loadEditorState(rootPath)
  useHeadingCollapseStore.getState().hydrate(rootPath, data)
}

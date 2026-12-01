// One save pipeline for every editable note: autosave, Cmd+S, tab switch,
// window blur, close, rename, workspace switch and the database popup.
//
// Contract
// - Saves are keyed by the tab's session id, not its path, so a rename in
//   the middle of a save still updates the right tab.
// - One write per session at a time. A save requested while another runs
//   waits for it and then saves whatever is still dirty.
// - Edit buffers are flushed before deciding whether the tab is dirty.
// - Each write sends the tab's disk baseline. A file changed or deleted
//   outside the app comes back as a conflict; the tab then stops autosaving
//   until the user picks Reload, Save a copy, Overwrite or Close.
// - Only the content snapshot that was written becomes the saved baseline.
//   Input typed during the write stays dirty and is saved next.
// - CSV tabs keep their drafts in the spreadsheet session; path changes and
//   "save all" flush those too, so no editor type is left behind.

import { flushCsv } from '@renderer/features/spreadsheet'
import { create } from 'zustand'
import { isWriteConflict, type WriteFileErrorCode } from '@shared/types'
import { useTabStore } from '../stores/tabStore'
import type { TabItem, TabSaveState } from '../types'
import {
  getTabFileContent,
  getTabSavePath,
  hasSemanticChangeFromDisk,
  isEditableMarkdownTab,
  isTabDirty,
  splitFrontmatter
} from '../utils/frontmatter'
import { discardEditBuffers, flushEditBuffers, hasPendingEdits } from './editBuffers'
import { describeMarkdownAdmissionFailure } from '@shared/documentAdmission'

export type SaveOutcome = 'saved' | 'clean' | 'conflict' | 'error' | 'missing'

export function isSaveSettled(outcome: SaveOutcome): boolean {
  return outcome === 'saved' || outcome === 'clean' || outcome === 'missing'
}

// --- Global indicator (tab bar) ---------------------------------------------

type GlobalSaveStatus = 'idle' | 'saving' | 'saved'

interface AutoSaveState {
  status: GlobalSaveStatus
  setStatus: (status: GlobalSaveStatus) => void
}

export const useAutoSaveStore = create<AutoSaveState>((set) => ({
  status: 'idle',
  setStatus: (status) => set({ status })
}))

export const SAVED_DISPLAY_DURATION = 1500
let savedTimer: ReturnType<typeof setTimeout> | null = null

function showGlobalStatus(status: GlobalSaveStatus): void {
  if (savedTimer) clearTimeout(savedTimer)
  savedTimer = null
  useAutoSaveStore.getState().setStatus(status)
  if (status === 'saved') {
    savedTimer = setTimeout(
      () => useAutoSaveStore.getState().setStatus('idle'),
      SAVED_DISPLAY_DURATION
    )
  }
}

// --- Session lookup -----------------------------------------------------------

export function findTabBySession(sessionId: string): TabItem | undefined {
  return useTabStore.getState().tabs.find((tab) => tab.sessionId === sessionId)
}

export function getSessionIdForTab(tabId: string): string | null {
  return useTabStore.getState().tabs.find((tab) => tab.id === tabId)?.sessionId ?? null
}

function setSaveState(sessionId: string, saveState: TabSaveState | undefined): void {
  useTabStore.getState().setTabSaveState(sessionId, saveState)
}

function describeFailure(code: WriteFileErrorCode, error: string): TabSaveState {
  if (code === 'CONFLICT_DELETED') {
    return {
      status: 'conflict',
      conflict: 'deleted',
      message: 'This file was deleted or moved outside the app. Your edits are kept here.'
    }
  }
  if (code === 'CONFLICT_CHANGED') {
    return {
      status: 'conflict',
      conflict: 'changed',
      message: 'This file was changed outside the app. Autosave is paused to keep both versions.'
    }
  }
  return { status: 'error', message: `Could not save: ${error}` }
}

// --- Serialization ------------------------------------------------------------

const inFlight = new Map<string, Promise<SaveOutcome>>()
/** Sessions held by a path change (rename/move); saves wait for it. */
const locks = new Map<string, Promise<unknown>>()

async function waitForSession(sessionId: string): Promise<boolean> {
  const lock = locks.get(sessionId)
  if (lock) {
    await lock.catch(() => {})
    return true
  }
  const running = inFlight.get(sessionId)
  if (running) {
    await running.catch(() => {})
    return true
  }
  return false
}

export interface SaveOptions {
  /** Write even over an external change or a deleted file. */
  force?: boolean
  /** Update the tab bar indicator (user-visible saves). */
  showStatus?: boolean
}

/** Save one session. Resolves once the latest content is on disk or the save failed. */
export async function saveTabSession(
  sessionId: string,
  options: SaveOptions = {}
): Promise<SaveOutcome> {
  if (await waitForSession(sessionId)) return saveTabSession(sessionId, options)

  await flushEditBuffers(sessionId)
  // Flushing yields; another caller may have started a save meanwhile. This
  // check and the registration below run without an await in between, so
  // two callers can never both reach the write.
  if (inFlight.has(sessionId) || locks.has(sessionId)) {
    await waitForSession(sessionId)
    return saveTabSession(sessionId, options)
  }

  const tab = findTabBySession(sessionId)
  if (!tab || !isEditableMarkdownTab(tab)) return 'missing'
  if (tab.saveState?.code === 'admission') {
    if (hasPendingEdits(sessionId))
      return tab.saveState.status === 'conflict' ? 'conflict' : 'error'
    setSaveState(
      sessionId,
      tab.saveState.status === 'conflict' ? { ...tab.saveState, code: undefined } : undefined
    )
  }
  if (!isTabDirty(tab)) {
    if (options.force && tab.saveState?.status === 'conflict') {
      // Forcing a clean tab means "write my version back" (e.g. recreate).
    } else {
      return tab.saveState?.status === 'conflict' ? 'conflict' : 'clean'
    }
  }
  if (tab.saveState?.status === 'conflict' && !options.force) return 'conflict'

  if (!options.force && !hasSemanticChangeFromDisk(tab)) {
    // Only Tiptap normalization differs from disk: re-align, do not rewrite.
    useTabStore.getState().markSaved(tab.id)
    return 'clean'
  }

  const written = {
    bodyContent: tab.bodyContent,
    frontmatterRaw: tab.frontmatter.raw,
    fileContent: getTabFileContent(tab)
  }
  const path = getTabSavePath(tab)
  const base = tab.diskBaseline
  setSaveState(sessionId, { status: 'saving' })
  if (options.showStatus) showGlobalStatus('saving')

  const task = (async (): Promise<SaveOutcome> => {
    const result = await window.api.writeFile(path, written.fileContent, {
      base,
      force: options.force
    })
    if (result.success) {
      useTabStore.getState().applySaveResult(sessionId, { ...written, baseline: result.baseline })
      setSaveState(sessionId, undefined)
      return 'saved'
    }
    setSaveState(sessionId, describeFailure(result.code, result.error))
    return isWriteConflict(result.code) ? 'conflict' : 'error'
  })().catch((err: unknown): SaveOutcome => {
    setSaveState(sessionId, {
      status: 'error',
      message: `Could not save: ${err instanceof Error ? err.message : String(err)}`
    })
    return 'error'
  })

  inFlight.set(sessionId, task)
  let outcome: SaveOutcome
  try {
    outcome = await task
  } finally {
    inFlight.delete(sessionId)
  }

  if (options.showStatus) showGlobalStatus(outcome === 'saved' ? 'saved' : 'idle')

  // Input that arrived during the write is still dirty: save it too.
  const after = findTabBySession(sessionId)
  if (outcome === 'saved' && after && isTabDirty(after)) {
    return saveTabSession(sessionId, { showStatus: options.showStatus })
  }
  return outcome
}

export async function saveTabById(tabId: string, options?: SaveOptions): Promise<SaveOutcome> {
  const sessionId = getSessionIdForTab(tabId)
  return sessionId ? saveTabSession(sessionId, options) : 'missing'
}

/** Save every open editable tab. True when all of them are on disk. */
export async function saveAllTabs(): Promise<boolean> {
  const sessions = useTabStore
    .getState()
    .tabs.filter(isEditableMarkdownTab)
    .map((tab) => tab.sessionId)
  const outcomes = await Promise.all(sessions.map((sessionId) => saveTabSession(sessionId)))
  if (!outcomes.every(isSaveSettled)) return false
  return flushCsv()
}

/**
 * Save a session, then run `action` (a rename or move) while further saves of
 * that session wait. The action never runs if the save failed, so a path
 * change can never strand unsaved input at the old path.
 */
export async function runAfterSave<T>(
  sessionId: string,
  action: () => Promise<T>
): Promise<{ ok: true; value: T } | { ok: false; outcome: SaveOutcome }> {
  const csvTab = findTabBySession(sessionId)
  if (csvTab?.previewFormat === 'csv' && !(await flushCsv(csvTab.id))) {
    return { ok: false, outcome: 'error' }
  }
  const outcome = await saveTabSession(sessionId)
  if (!isSaveSettled(outcome)) return { ok: false, outcome }
  // Synchronous re-check: nothing may start between this and the lock.
  if (inFlight.has(sessionId) || locks.has(sessionId)) {
    await waitForSession(sessionId)
    return runAfterSave(sessionId, action)
  }

  const task = action()
  locks.set(sessionId, task)
  try {
    return { ok: true, value: await task }
  } finally {
    if (locks.get(sessionId) === task) locks.delete(sessionId)
  }
}

export function describeUnsavedOutcome(outcome: SaveOutcome): string {
  return outcome === 'conflict'
    ? 'The file changed outside the app. Resolve the conflict first.'
    : 'The file could not be saved. Your edits are kept in the tab.'
}

// --- Closing ------------------------------------------------------------------

export function confirmDiscardTabEdits(tab: TabItem): boolean {
  return !isTabDirty(tab) || window.confirm('Close without saving your edits?')
}

/**
 * Close tabs after their edits are on disk. Deleted files can close without
 * saving, with confirmation for local edits. Other save failures keep tabs
 * open (the first one is activated so its banner is visible) and are returned.
 */
export async function closeTabsAfterSave(tabIds: string[]): Promise<string[]> {
  const store = useTabStore.getState()
  const targets = store.tabs.filter((tab) => tabIds.includes(tab.id))
  const results = await Promise.all(
    targets.map(async (tab) => {
      const outcome = isEditableMarkdownTab(tab) ? await saveTabSession(tab.sessionId) : 'clean'
      const current = findTabBySession(tab.sessionId)
      if (outcome === 'conflict' && current?.saveState?.conflict === 'deleted') {
        if (confirmDiscardTabEdits(current)) {
          discardEditBuffers(tab.sessionId)
          return { tab, outcome: 'clean' as const }
        }
      }
      return { tab, outcome }
    })
  )

  // Re-resolve ids: a tab may have been renamed while saving.
  const closable = results
    .filter((entry) => isSaveSettled(entry.outcome))
    .map((entry) => findTabBySession(entry.tab.sessionId)?.id)
    .filter((id): id is string => Boolean(id))
  const failed = results
    .filter((entry) => !isSaveSettled(entry.outcome))
    .map((entry) => findTabBySession(entry.tab.sessionId)?.id ?? entry.tab.id)

  if (closable.length === 1) {
    useTabStore.getState().closeTab(closable[0])
  } else if (closable.length > 1) {
    useTabStore.getState().closeTabs(closable, { preserveInHistory: true })
  }
  if (failed.length > 0) useTabStore.getState().setActiveTab(failed[0])
  return failed
}

export async function closeTabAfterSave(tabId: string): Promise<boolean> {
  return (await closeTabsAfterSave([tabId])).length === 0
}

// --- Conflict / failure recovery ---------------------------------------------

/** Drop local edits and load the file as it is on disk now. */
export async function reloadTabFromDisk(sessionId: string): Promise<'reloaded' | 'missing-file'> {
  const tab = findTabBySession(sessionId)
  if (!tab) return 'missing-file'
  const result = await window.api.readFile(getTabSavePath(tab))
  if (result.success && result.kind === 'blocked') {
    throw new Error(`${describeMarkdownAdmissionFailure(result.reason)} Your draft has been kept.`)
  }
  if (!result.success || result.kind !== 'markdown') return 'missing-file'
  discardEditBuffers(sessionId)
  const current = findTabBySession(sessionId)
  if (!current) return 'reloaded'
  useTabStore
    .getState()
    .reloadContent(current.id, splitFrontmatter(result.content, result.baseline))
  return 'reloaded'
}

function copyPathFor(filePath: string, attempt: number): string {
  const slash = filePath.lastIndexOf('/')
  const dir = filePath.slice(0, slash)
  const name = filePath.slice(slash + 1)
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  const suffix = attempt === 1 ? ' copy' : ` copy ${attempt}`
  return `${dir}/${stem}${suffix}${ext}`
}

/**
 * Write the tab's current content (including pending input) to a new file
 * next to the original. The original tab keeps its draft and its conflict.
 * Returns the new path.
 */
export async function saveTabCopy(sessionId: string): Promise<string> {
  await flushEditBuffers(sessionId)
  const tab = findTabBySession(sessionId)
  if (!tab || !isEditableMarkdownTab(tab)) throw new Error('Nothing to save')
  const content = getTabFileContent(tab)
  const original = getTabSavePath(tab)

  for (let attempt = 1; attempt <= 50; attempt++) {
    const target = copyPathFor(original, attempt)
    const result = await window.api.writeFile(target, content, { createOnly: true })
    if (result.success) return target
    if (result.code !== 'EXISTS') throw new Error(result.error)
  }
  throw new Error('Could not find a free name for the copy')
}

/** Close without saving. The draft stays in closed-tab history (Cmd+Shift+T). */
export function discardAndCloseTab(sessionId: string): void {
  const tab = findTabBySession(sessionId)
  if (!tab) return
  discardEditBuffers(sessionId)
  useTabStore.getState().closeTab(tab.id, { preserveInHistory: true })
}

/**
 * Explorer rename/move of a file or folder: save every open note under
 * `pathPrefix`, then run the move while their saves wait. If any note fails
 * to save, nothing moves and the failure is returned.
 */
export async function runPathChangeAfterSave<T>(
  pathPrefix: string,
  action: () => Promise<T>
): Promise<{ ok: true; value: T } | { ok: false; outcome: SaveOutcome }> {
  const sessions = useTabStore
    .getState()
    .tabs.filter(
      (tab) =>
        isEditableMarkdownTab(tab) &&
        (tab.id === pathPrefix ||
          tab.id.startsWith(`${pathPrefix}/`) ||
          getTabSavePath(tab).startsWith(`${pathPrefix}/`))
    )
    .map((tab) => tab.sessionId)

  if (!(await flushCsv(pathPrefix))) return { ok: false, outcome: 'error' }
  const outcomes = await Promise.all(sessions.map((sessionId) => saveTabSession(sessionId)))
  const failed = outcomes.find((outcome) => !isSaveSettled(outcome))
  if (failed) return { ok: false, outcome: failed }

  if (sessions.some((sessionId) => inFlight.has(sessionId) || locks.has(sessionId))) {
    await Promise.all(sessions.map((sessionId) => waitForSession(sessionId)))
    return runPathChangeAfterSave(pathPrefix, action)
  }

  const task = action()
  for (const sessionId of sessions) locks.set(sessionId, task)
  try {
    return { ok: true, value: await task }
  } finally {
    for (const sessionId of sessions) if (locks.get(sessionId) === task) locks.delete(sessionId)
  }
}

import { useTabStore } from '../stores/tabStore'
import { useHtmlPageStore } from '../stores/htmlPageStore'
import {
  getTabFileContent,
  getTabSavePath,
  isEditableMarkdownTab,
  isTabDirty
} from '../utils/frontmatter'
import { toTabOpenPayload } from '../utils/readFileView'
import { hasPendingEdits } from './editBuffers'
import { recordDiagnostic } from '@renderer/shared/diagnostics/diagnostics'
import type { FileDiskStat } from '@shared/types'
import { reloadTabFromDisk } from './tabSaveService'

export const previewDiskStats = new Map<string, FileDiskStat & { nonce: number }>()
const watcherHashes = new Map<string, string>()
const syncTasks = new Map<string, Promise<void>>()
useTabStore.subscribe((state) => {
  const paths = new Set(state.tabs.map(getTabSavePath))
  for (const path of watcherHashes.keys()) if (!paths.has(path)) watcherHashes.delete(path)
  for (const path of previewDiskStats.keys()) if (!paths.has(path)) previewDiskStats.delete(path)
})

export async function syncTabFromDisk(
  filePath: string,
  source: 'watcher' | 'check'
): Promise<void> {
  const previous = syncTasks.get(filePath)
  if (source === 'check' && previous) return previous
  const next = (previous ?? Promise.resolve())
    .catch(() => {})
    .then(() => performSync(filePath, source))
  syncTasks.set(filePath, next)
  try {
    await next
  } finally {
    if (syncTasks.get(filePath) === next) syncTasks.delete(filePath)
  }
}

async function performSync(filePath: string, source: 'watcher' | 'check'): Promise<void> {
  const { tabs, reloadContent, invalidatePreview, setTabSaveState } = useTabStore.getState()
  const tab = tabs.find((t) => getTabSavePath(t) === filePath)
  if (!tab) return

  if (tab.viewKind === 'preview') {
    // A page that saved its own HTML keeps its state; the pane offers a
    // reload instead. Edits from other apps still reload right away.
    if (tab.previewFormat === 'html' && (await window.api.customPageIsSelfSave(filePath))) {
      useHtmlPageStore.getState().markSelfSaved(tab.id)
      return
    }
    reportMiss(source, filePath)
    invalidatePreview(tab.id)
    return
  }

  if (!isEditableMarkdownTab(tab) && tab.viewKind !== 'blocked') return

  const result = await window.api.readFile(filePath)
  if (!result.success) return
  if (result.kind !== 'markdown' && result.kind !== 'blocked') return
  if (source === 'watcher' && result.kind === 'markdown')
    watcherHashes.set(filePath, result.baseline.hash)

  // Re-read the tab: it may have changed while the file was being read.
  const current = useTabStore
    .getState()
    .tabs.find((t) => t.sessionId === tab.sessionId && getTabSavePath(t) === filePath)
  if (!current || (current.viewKind !== 'editor' && current.viewKind !== 'blocked')) return
  if (current.diskBaseline?.hash !== tab.diskBaseline?.hash) return
  if (result.kind === 'blocked' && (isTabDirty(current) || hasPendingEdits(current.sessionId))) {
    reportMiss(source, filePath)
    setTabSaveState(current.sessionId, {
      status: 'conflict',
      conflict: 'changed',
      message: 'This file was changed outside the app. Autosave is paused to keep both versions.'
    })
    return
  }
  if (result.kind === 'blocked' || current.viewKind === 'blocked') {
    reportMiss(source, filePath)
    reloadContent(current.id, toTabOpenPayload(result))
    return
  }

  // Same bytes we already know about (our own write echoed from another
  // window, or a touch): nothing to do.
  if (
    current.diskBaseline?.hash === result.baseline.hash ||
    result.content ===
      getTabFileContent({
        ...current,
        bodyContent: current.savedBodyContent,
        frontmatter: { ...current.frontmatter, raw: current.frontmatter.savedRaw }
      })
  ) {
    useTabStore.getState().applyDocumentUpdate((state) => ({
      tabs: state.tabs.map((t) =>
        t.sessionId === current.sessionId && t.viewKind === 'editor'
          ? { ...t, diskBaseline: result.baseline }
          : t
      )
    }))
    return
  }

  reportMiss(source, filePath, result.baseline.hash)
  if (!isTabDirty(current) && !hasPendingEdits(current.sessionId)) {
    // Clean tab: silent reload (also clears a stale save problem).
    reloadContent(current.id, toTabOpenPayload(result))
    return
  }

  // Dirty tab: keep the draft and the old baseline, pause autosave, and
  // let the banner offer Reload / Save a copy / Overwrite.
  setTabSaveState(current.sessionId, {
    status: 'conflict',
    conflict: 'changed',
    message: 'This file was changed outside the app. Autosave is paused to keep both versions.'
  })
}

export async function manuallyReloadTab(tabId: string): Promise<void> {
  const tab = useTabStore.getState().tabs.find((tab) => tab.id === tabId)
  if (!tab) return
  if (
    (isTabDirty(tab) || hasPendingEdits(tab.sessionId)) &&
    !window.confirm('Discard your edits and reload the file from disk?')
  )
    return
  if (tab.viewKind === 'preview') {
    useTabStore.getState().invalidatePreview(tab.id)
    return
  }
  const result = await reloadTabFromDisk(tab.sessionId)
  if (result === 'missing-file') throw new Error('The file no longer exists on disk')
}

function reportMiss(source: 'watcher' | 'check', filePath: string, hash?: string): void {
  if (source === 'check' && (hash === undefined || watcherHashes.get(filePath) !== hash))
    recordDiagnostic({ category: 'external-sync', message: '[external-sync] missed-by-watcher' })
}

// openWorkspace - the single workspace-open flow (picker, scan, prepare, restore)

import { basename } from '@renderer/lib/pathUtils'
import type { ScanResult } from '@shared/types'
import { recordWorkspaceOpen } from '@renderer/shared/diagnostics/diagnostics'
import { useSettingsStore } from '../../settings'
import { useRecentFilesStore } from '../../search'
import { useTabStore } from '../../editor/stores/tabStore'
import { useWorkspaceStore } from '../stores/workspaceStore'
import { useWorkspaceOpenStore } from '../stores/workspaceOpenStore'
import { prepareWindowWorkspaceContext, saveTabsBeforeWorkspaceSwitch } from './workspaceContext'

/** Tab restore normally reports completion; this caps a stuck restoring stage. */
const RESTORE_STAGE_TIMEOUT_MS = 20_000

export interface OpenWorkspaceOptions {
  /** Folder to open. Omit to show the folder picker first. */
  path?: string
  /** Called when the folder no longer exists (it was removed from the list). */
  onMissing?: (path: string) => void
  /** Called right after the new tree is applied, before tab restore. */
  onOpened?: (scan: ScanResult) => void
}

/**
 * A tabs-first run lost its scan to a newer open. If its root is still the
 * current one, its tree would stay empty; scan it again in the background.
 */
function completeAbandonedTree(path: string): void {
  const workspace = useWorkspaceStore.getState()
  if (workspace.rootPath === path && workspace.treeStatus === 'loading')
    void workspace.rescanWorkspace()
}

/** A tabs-first run whose folder turned out to be gone: back to no workspace. */
async function abandonTabsFirstWorkspace(path: string): Promise<void> {
  if (useWorkspaceStore.getState().rootPath !== path) return
  useTabStore.getState().closeAllTabs()
  useWorkspaceStore.getState().clearWorkspace()
  await window.api.setWindowWorkspaceContext({ workspacePath: null })
}

/**
 * Opens a workspace with visible stages. A newer open or a cancel makes this
 * run stale: its folder scan is aborted in main and the current workspace is kept.
 * Cancelling is possible until the previous workspace's tabs are closed
 * (stages `choosing` and `scanning`).
 *
 * When this window has no workspace yet (startup), the run is tabs-first: the
 * root becomes current right after the scan starts, so saved tabs reopen while
 * the tree is read. The tree area shows the scan's progress meanwhile, and
 * everything that needs the whole tree (recent-file pruning, the launch
 * target, the file watcher) waits for it.
 *
 * Resolves to the scan result, or null when cancelled, superseded or failed.
 */
export async function openWorkspace(
  options: OpenWorkspaceOptions = {}
): Promise<ScanResult | null> {
  const openStore = useWorkspaceOpenStore.getState()
  const epoch = openStore.begin(options.path ?? null)
  const isCurrent = (): boolean => useWorkspaceOpenStore.getState().isCurrent(epoch)
  const retry = (): void => void openWorkspace(options)

  try {
    let path = options.path
    if (!path) {
      openStore.setStage(epoch, 'choosing')
      const picked = await window.api.pickDirectory({ title: 'Select a folder to open' })
      if (!isCurrent()) return null
      if (!picked.success) {
        if (picked.cancelled) useWorkspaceOpenStore.getState().finish(epoch)
        else useWorkspaceOpenStore.getState().fail(epoch, picked.error, retry)
        return null
      }
      path = picked.path
    }

    useWorkspaceOpenStore.getState().setStage(epoch, 'scanning', path)
    const tabsFirst = useWorkspaceStore.getState().rootPath === null
    if (tabsFirst) {
      useWorkspaceOpenStore.getState().setTabsFirst(epoch)
      // No previous workspace to save or close: this only tells main which
      // workspace the window reads from, so tab files can load during the scan.
      // It must come before the scan request: main drops the responses of
      // requests that were in flight when a window's workspace changed.
      await prepareWindowWorkspaceContext(path)
      if (!isCurrent()) return null
    }
    const requestId = `open-${epoch}-${Date.now()}`
    useWorkspaceOpenStore.getState().setScanRequest(epoch, requestId)
    const scanning = window.api.openWorkspacePath(path, requestId)
    if (tabsFirst && useWorkspaceStore.getState().rootPath === null)
      useWorkspaceStore.getState().beginWorkspace(path, basename(path))
    const result = await scanning
    useWorkspaceOpenStore.getState().setScanRequest(epoch, null)
    if (!isCurrent()) {
      if (tabsFirst) completeAbandonedTree(path)
      return null
    }
    if (!result.success && result.cancelled) {
      useWorkspaceOpenStore.getState().finish(epoch)
      if (tabsFirst) completeAbandonedTree(path)
      return null
    }
    if (!result.success) {
      if (result.invalidPath) {
        if (tabsFirst) await abandonTabsFirstWorkspace(path)
        useSettingsStore.getState().removeMaekWorkspace(path)
        options.onMissing?.(path)
        useWorkspaceOpenStore.getState().finish(epoch)
        return null
      }
      // A tabs-first tree stays loading; Retry opens the same root and completes it.
      useWorkspaceOpenStore.getState().fail(epoch, result.error, retry)
      return null
    }

    // Leaving a workspace closes its tabs; never do that over unsaved edits.
    // A failed save keeps the current workspace so the draft and its banner stay.
    if (!(await saveTabsBeforeWorkspaceSwitch(result.data.rootPath))) {
      if (isCurrent()) {
        useWorkspaceOpenStore
          .getState()
          .fail(
            epoch,
            'Some notes could not be saved. Resolve them before switching workspaces.',
            retry
          )
      }
      return null
    }
    if (!isCurrent()) return null

    // From here the previous workspace is saved and closed: no more cancel.
    useWorkspaceOpenStore.getState().setStage(epoch, 'preparing')
    const scan = result.data
    // `openWorkspacePath` already ran `initMaek` and fails the open if it cannot.
    const workspace = { path, name: basename(path) }
    await window.api.registerWorkspace(workspace)
    useSettingsStore.getState().addMaekWorkspace(workspace)
    await window.api.setLastWorkspace(path)

    const recentResult = await window.api.loadRecentFiles(path)
    // A tabs-first root is current already, but its tabs were restored by this
    // run; that is tracked by `restoredPath` below, not by `previousRoot`.
    const previousRoot = tabsFirst ? null : useWorkspaceStore.getState().rootPath
    if (!tabsFirst) await prepareWindowWorkspaceContext(scan.rootPath)
    if (useWorkspaceOpenStore.getState().epoch !== epoch) return null

    useRecentFilesStore.getState().hydrate(path, recentResult.success ? recentResult.data : null)
    // Only against the whole tree: a partial one would drop recents not read yet.
    useRecentFilesStore.getState().pruneMissing(
      new Set(scan.files.map((file) => file.id)),
      scan.files.filter((file) => file.deferred).map((file) => file.id)
    )
    useWorkspaceStore.getState().setWorkspace(scan)
    recordWorkspaceOpen({
      treeMs: Date.now() - useWorkspaceOpenStore.getState().startedAt,
      entries: scan.files.length,
      tabsFirst
    })
    options.onOpened?.(scan)

    const restored = useWorkspaceOpenStore.getState().restoredPath === scan.rootPath
    if (previousRoot === scan.rootPath || restored) {
      // Same workspace reopened, or tabs came back while the tree loaded.
      useWorkspaceOpenStore.getState().finish(epoch)
    } else {
      useWorkspaceOpenStore.getState().setStage(epoch, 'restoring')
      setTimeout(() => useWorkspaceOpenStore.getState().finish(epoch), RESTORE_STAGE_TIMEOUT_MS)
    }
    return scan
  } catch (err) {
    console.error('[openWorkspace] failed:', err)
    useWorkspaceOpenStore
      .getState()
      .fail(epoch, err instanceof Error ? err.message : 'Failed to open workspace', retry)
    return null
  }
}

// openWorkspace - the single workspace-open flow (picker, scan, prepare, restore)

import { basename } from '@renderer/lib/pathUtils'
import type { ScanResult } from '@shared/types'
import { useSettingsStore } from '../../settings'
import { useRecentFilesStore } from '../../search'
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
 * Opens a workspace with visible stages. A newer open or a cancel makes this
 * run stale: its folder scan is aborted in main and the current workspace is kept.
 * Cancelling is possible until the previous workspace's tabs are closed
 * (stages `choosing` and `scanning`).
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
    const requestId = `open-${epoch}-${Date.now()}`
    useWorkspaceOpenStore.getState().setScanRequest(epoch, requestId)
    const result = await window.api.openWorkspacePath(path, requestId)
    useWorkspaceOpenStore.getState().setScanRequest(epoch, null)
    if (!isCurrent()) return null
    if (!result.success && result.cancelled) {
      useWorkspaceOpenStore.getState().finish(epoch)
      return null
    }
    if (!result.success) {
      if (result.invalidPath) {
        useSettingsStore.getState().removeMaekWorkspace(path)
        options.onMissing?.(path)
        useWorkspaceOpenStore.getState().finish(epoch)
        return null
      }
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
    const initResult = await window.api.initMaek(path)
    if (initResult.success) {
      const workspace = { path, name: basename(path) }
      await window.api.registerWorkspace(workspace)
      useSettingsStore.getState().addMaekWorkspace(workspace)
    }
    await window.api.setLastWorkspace(path)

    const recentResult = await window.api.loadRecentFiles(path)
    const previousRoot = useWorkspaceStore.getState().rootPath
    await prepareWindowWorkspaceContext(scan.rootPath)
    if (useWorkspaceOpenStore.getState().epoch !== epoch) return null

    useRecentFilesStore.getState().hydrate(path, recentResult.success ? recentResult.data : null)
    useRecentFilesStore.getState().pruneMissing(new Set(scan.files.map((file) => file.id)))
    useWorkspaceStore.getState().setWorkspace(scan)
    options.onOpened?.(scan)

    if (previousRoot === scan.rootPath) {
      // Same workspace reopened: the tab session is already loaded.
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

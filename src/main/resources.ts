// What a window holds while it is open, and how it lets go of it.

import { DeleteSnapshotStore } from './fs/deleteSnapshot'
import { closeAllDatabaseDbs } from './maek/databaseDb'
import { browserPages, customPageHost } from './preview/htmlPages'
import { MediaStreams } from './preview/mediaStreams'
import { xlsxPreviewSupervisor } from './preview/xlsx/supervisor'
import { watchService } from './workspace/watching'

export const deleteSnapshots = new DeleteSnapshotStore()

export const mediaStreams = new MediaStreams()

/** The window closed, loaded another document or switched workspace: drop everything it opened. */
export function releaseWindowResources(windowId: number): void {
  deleteSnapshots.clear(windowId)
  mediaStreams.closeOwner(windowId)
  xlsxPreviewSupervisor.disposeOwner(windowId)
  customPageHost.unmountOwner(windowId)
  browserPages.closeOwner(windowId)
}

/** Stop the watchers and close the databases before the app quits or installs an update. */
export function cleanupRuntimeForQuit(
  options: { forceKillWatchers?: boolean; reason?: string } = {}
): void {
  watchService.stopAll({
    traceId: `stop-all-${Date.now()}`,
    reason: options.reason ?? 'app-quit',
    forceKill: options.forceKillWatchers
  })
  closeAllDatabaseDbs()
}

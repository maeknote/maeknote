// The update state that About and the banner show. It is saved, so a postponed update is offered
// again on the next start. updater.ts does the checking and installing.

import { BrowserWindow } from 'electron'
import { IPC_CHANNELS } from '../shared/constants'
import { DEFAULT_PERSISTED_UPDATE_STATE } from '../shared/types'
import type { PersistedUpdateState, UpdateStateChangedPayload } from '../shared/types'
import { store } from './appStore'
import { initAutoUpdater, updatesEnabled } from './updater'

export function getUpdateState(): PersistedUpdateState {
  return updatesEnabled()
    ? store.get('updateState', DEFAULT_PERSISTED_UPDATE_STATE)
    : { ...DEFAULT_PERSISTED_UPDATE_STATE, status: 'disabled' }
}

/** Save a change and tell every window. */
export function patchUpdateState(patch: Partial<PersistedUpdateState>): PersistedUpdateState {
  const current = getUpdateState()
  if (current.status === 'disabled') return current
  const updated: PersistedUpdateState = { ...current, ...patch }
  store.set('updateState', updated)
  const payload: UpdateStateChangedPayload = { state: updated }
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send(IPC_CHANNELS.UPDATE_STATE_CHANGED, payload)
    }
  }
  return updated
}

/**
 * Startup: a check or download the last run did not finish is offered again instead of spinning
 * forever, and "Later" hides the banner for one run only.
 */
export function recoverUpdateState(): void {
  const saved = getUpdateState()
  let state = saved
  if (state.status === 'checking') {
    state = {
      ...state,
      status: 'error',
      targetVersion: null,
      userDecision: 'none',
      deferredAt: null,
      lastCheckedAt: Date.now(),
      lastError: 'Previous update check was interrupted. Please retry.',
      bannerVisible: true
    }
  } else if (state.status === 'downloading') {
    state = {
      ...state,
      status: 'available',
      userDecision: 'none',
      deferredAt: null,
      lastCheckedAt: Date.now(),
      lastError: null,
      bannerVisible: true
    }
  }
  if (
    state.userDecision === 'deferred' &&
    state.status !== 'idle' &&
    state.status !== 'up-to-date'
  ) {
    state = { ...state, bannerVisible: true }
  }
  if (state !== saved) store.set('updateState', state)
}

/** Check for an update shortly after startup and follow its progress. */
export function startUpdates(mainWindow: BrowserWindow): void {
  initAutoUpdater(mainWindow, {
    onUpdateDownloading: () => {
      patchUpdateState({
        status: 'downloading',
        lastCheckedAt: Date.now(),
        lastError: null,
        bannerVisible: true
      })
    },
    onUpdateAvailable: (version) => {
      patchUpdateState({
        status: 'available',
        targetVersion: version,
        lastCheckedAt: Date.now(),
        lastError: null,
        bannerVisible: true
      })
    },
    onUpdateDownloaded: (version) => {
      patchUpdateState({
        status: 'downloaded',
        targetVersion: version,
        lastError: null,
        bannerVisible: true
      })
    },
    onUpdateNotAvailable: () => {
      patchUpdateState({
        status: 'up-to-date',
        targetVersion: null,
        userDecision: 'none',
        lastCheckedAt: Date.now(),
        lastError: null,
        bannerVisible: false
      })
    },
    onError: (message) => {
      patchUpdateState({
        status: 'error',
        lastCheckedAt: Date.now(),
        lastError: message,
        bannerVisible: true
      })
    }
  })
}

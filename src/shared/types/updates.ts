// Auto-update state.

/**
 * Update lifecycle status notes:
 * [L1] idle: Initial state before any update check.
 * [L2] available: A newer version is available.
 * [L3] checking: Update check is in progress.
 * [L4] downloading: Update payload is downloading.
 * [L5] downloaded: Update is downloaded and ready to install.
 * [L6] up-to-date: Current app version is the latest.
 * [L7] error: Update check/download/install trigger failed.
 */
export type UpdateLifecycleStatus =
  | 'idle'
  | 'available'
  | 'checking'
  | 'downloading'
  | 'downloaded'
  | 'up-to-date'
  | 'error'
  /** Development and self-built apps have no update feed. Never persisted. */
  | 'disabled'

/**
 * User decision notes:
 * [D1] none: No user action recorded yet.
 * [D2] deferred: User chose to update later.
 * [D3] update-now: User chose to start or retry update now.
 * [D4] restart-now: User chose to restart and apply update.
 */
export type UpdateUserDecision = 'none' | 'deferred' | 'update-now' | 'restart-now'

export interface PersistedUpdateState {
  status: UpdateLifecycleStatus
  targetVersion: string | null
  userDecision: UpdateUserDecision
  deferredAt: number | null
  lastCheckedAt: number | null
  lastError: string | null
  bannerVisible: boolean
}

export const DEFAULT_PERSISTED_UPDATE_STATE: PersistedUpdateState = {
  status: 'idle',
  targetVersion: null,
  userDecision: 'none',
  deferredAt: null,
  lastCheckedAt: null,
  lastError: null,
  bannerVisible: false
}

export interface UpdateEventPayload {
  version: string
}

export interface UpdateStateChangedPayload {
  state: PersistedUpdateState
}

export type CheckForUpdatesResult =
  | { status: 'available'; version: string }
  | { status: 'not-available' }
  | { status: 'error'; error: string }

export type GetUpdateStateResult =
  | { success: true; state: PersistedUpdateState }
  | { success: false; error: string }

export interface SetUpdateStateRequest {
  patch: Partial<PersistedUpdateState>
}

export type SetUpdateStateResult =
  | { success: true; state: PersistedUpdateState }
  | { success: false; error: string }

export type InstallUpdateNowResult = { success: true } | { success: false; error: string }

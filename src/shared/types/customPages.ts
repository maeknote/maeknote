// HTML pages: how they are mounted, and what they may do.

/**
 * `manifest`: the page declared its files in `maek.page.json`/`<page>.maek.json`.
 * `free`: no manifest; the page edits text files in its own folder by path
 * after the user allows it once.
 */
export type CustomPageMode = 'manifest' | 'free'

export interface CustomPageMountInfo {
  mountId: string
  /** `maek-preview://p-<hash>/_pages/<mount>/<page path>` */
  pageUrl: string
  mode: CustomPageMode
  /** Workspace-relative path of the page HTML. */
  page: string
  /** Folder a free page may edit ("" is the workspace root). */
  scope: string
  /** Whether the page can save without asking first. */
  granted: boolean
  /** False when the page is outside a workspace and can only be viewed. */
  writable: boolean
  pageId: string | null
  title: string | null
}

/** `save`: write files in the page folder. `read`: query note properties across the workspace. */
export type CustomPagePermissionKind = 'save' | 'read'

/** A free page waiting for the user to allow its first save or its first note query. */
export interface CustomPagePermissionRequest {
  requestId: string
  kind: CustomPagePermissionKind
  mountId: string
  page: string
  scope: string
  /** Workspace-relative paths the page tried to save. */
  files: string[]
}

export interface CustomPagePermissionEvent extends CustomPagePermissionRequest {
  status: 'pending' | 'closed'
}

export interface CustomPageGrantEvent {
  /** Workspace real path the grant belongs to. */
  root: string
  page: string
  granted: boolean
}

export interface CustomPageState {
  mode: CustomPageMode
  page: string
  scope: string
  granted: boolean
  writable: boolean
  pending: CustomPagePermissionRequest | null
  /** True once the page loaded `_api/page.js`; false means it is not connected to the page API. */
  pageApiRequested: boolean
}

export type CustomPageStateResult =
  | { success: true; state: CustomPageState }
  | { success: false; error: string }

export interface CustomPageDecideRequest {
  requestId: string
  allow: boolean
}

export interface CustomPageSetGrantRequest {
  mountId: string
  granted: boolean
}

export type CustomPageActionResult = { success: true } | { success: false; error: string }

export interface OpenBrowserPageRequest {
  filePath: string
}

export interface StopBrowserPageRequest {
  mountId: string
}

export type OpenBrowserPageResult =
  | { success: true; page: CustomPageMountInfo }
  | { success: false; error: string }

/** Main → renderer: an HTML page asked to open a workspace file (`page.openNote`). */
export interface CustomPageOpenFileEvent {
  /** Workspace-relative, forward slashes. */
  path: string
  mode: 'preview' | 'pin'
}

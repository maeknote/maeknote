// Windows: what a new one opens with, and links that leave the app.

export type WindowLaunchTargetKind = 'workspace' | 'folder' | 'file'

export interface WindowLaunchContext {
  workspacePath: string
  targetPath: string | null
  targetKind: WindowLaunchTargetKind
}

export type GetWindowLaunchContextResult =
  | { success: true; context: WindowLaunchContext | null }
  | { success: false; error: string }

export interface SetWindowWorkspaceContextRequest {
  workspacePath: string | null
}

export interface SetPinchZoomEnabledRequest {
  enabled: boolean
}

export interface OpenWorkspaceInNewWindowRequest {
  workspacePath: string
}

export interface OpenPathInNewWindowRequest {
  workspacePath: string
  targetPath: string
  targetKind: Extract<WindowLaunchTargetKind, 'folder' | 'file'>
}

export type OpenInNewWindowResult = { success: true } | { success: false; error: string }

export interface OpenExternalUrlRequest {
  url: string
}

export type OpenExternalUrlResult = { success: true } | { success: false; error: string }

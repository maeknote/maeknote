// Open tabs, recent files and folded headings, stored per workspace in the .maek folder.

import { IPC_CHANNELS } from '../../shared/constants'
import type {
  ApplyRecentFilesResult,
  GetTabSessionRoleRequest,
  GetTabSessionRoleResult,
  LoadRecentFilesResult,
  LoadTabSessionResult,
  RecentFilesData,
  SaveRecentFilesResult,
  SaveTabSessionResult,
  TabSession
} from '../../shared/types'
import type {
  CollapsedHeadingsPatch,
  EditorStateData,
  RecentFileOp
} from '../../shared/workspaceMetadata'
import {
  applyRecentFilesOps,
  loadEditorState,
  loadRecentFiles,
  loadTabSession,
  patchEditorState,
  saveRecentFiles,
  saveTabSession
} from '../maek/maekManager'
import type { IpcRegistrar } from '../security/ipc'
import { claimTabSessionRole, tabSessionOwners } from '../windows/tabSessionRoles'
import { sendToWorkspaceWindows, windowWorkspaceContexts } from '../windows/windowState'

export function registerSessionHandlers(ipcMain: IpcRegistrar): void {
  ipcMain.handle(
    IPC_CHANNELS.TAB_SESSION_GET_ROLE,
    (event, req: GetTabSessionRoleRequest): GetTabSessionRoleResult => {
      try {
        if (!req.workspacePath) {
          return { success: false, error: 'workspacePath is required' }
        }
        const windowId = event.sender.id
        const owner = tabSessionOwners.get(req.workspacePath)
        if (owner === windowId) {
          return { success: true, role: 'owner' }
        }
        // If no owner is recorded for this workspace and this window claims it,
        // promote it to owner. This covers the case where the window's current
        // workspace isn't tracked yet (e.g. workspace opened via UI before any
        // role query), and the case where the previous owner crashed.
        if (owner === undefined && windowWorkspaceContexts.get(windowId) === req.workspacePath) {
          const role = claimTabSessionRole(windowId, req.workspacePath)
          return { success: true, role }
        }
        return { success: true, role: 'follower' }
      } catch (error) {
        console.error('[IPC] get tab session role error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to get tab session role'
        }
      }
    }
  )

  // Save tab session to .maek/tabs.json
  ipcMain.handle(
    IPC_CHANNELS.TABS_SAVE_SESSION,
    async (
      event,
      req: { workspacePath: string; session: TabSession }
    ): Promise<SaveTabSessionResult> => {
      try {
        // Ownership check: only the owner window for this workspace may write.
        // Followers may attempt a save during workspace switch; reject silently.
        const owner = tabSessionOwners.get(req.workspacePath)
        if (owner !== event.sender.id) {
          return { success: false, error: 'not tab session owner' }
        }
        await saveTabSession(req.workspacePath, req.session)
        return { success: true }
      } catch (err) {
        console.error('[IPC] save tab session error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to save tab session'
        }
      }
    }
  )

  // Load tab session from .maek/tabs.json
  ipcMain.handle(
    IPC_CHANNELS.TABS_LOAD_SESSION,
    async (_, req: { workspacePath: string }): Promise<LoadTabSessionResult> => {
      try {
        const session = await loadTabSession(req.workspacePath)
        if (!session) {
          return { success: false, error: 'No tab session found' }
        }
        return { success: true, session }
      } catch (err) {
        console.error('[IPC] load tab session error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to load tab session'
        }
      }
    }
  )

  // Save recent files to .maek/recentFiles.json
  ipcMain.handle(
    IPC_CHANNELS.RECENT_FILES_SAVE,
    async (
      _,
      req: { workspacePath: string; data: RecentFilesData }
    ): Promise<SaveRecentFilesResult> => {
      try {
        await saveRecentFiles(req.workspacePath, req.data)
        return { success: true }
      } catch (err) {
        console.error('[IPC] save recent files error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to save recent files'
        }
      }
    }
  )

  // Merge recent-file operations into .maek/recentFiles.json
  ipcMain.handle(
    IPC_CHANNELS.RECENT_FILES_APPLY,
    async (
      _,
      req: { workspacePath: string; ops: RecentFileOp[] }
    ): Promise<ApplyRecentFilesResult> => {
      try {
        return { success: true, data: await applyRecentFilesOps(req.workspacePath, req.ops) }
      } catch (err) {
        console.error('[IPC] apply recent files error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to update recent files'
        }
      }
    }
  )

  // Load recent files from .maek/recentFiles.json
  ipcMain.handle(
    IPC_CHANNELS.RECENT_FILES_LOAD,
    async (_, req: { workspacePath: string }): Promise<LoadRecentFilesResult> => {
      try {
        const data = await loadRecentFiles(req.workspacePath)
        if (!data) {
          return { success: false, error: 'No recent files found' }
        }
        return { success: true, data }
      } catch (err) {
        console.error('[IPC] load recent files error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to load recent files'
        }
      }
    }
  )

  // Per-note editor UI state (.maek/editor-state.json)
  ipcMain.handle(
    IPC_CHANNELS.EDITOR_STATE_LOAD,
    async (_, req: { workspacePath: string }): Promise<EditorStateData | null> => {
      try {
        return await loadEditorState(req.workspacePath)
      } catch (err) {
        console.error('[IPC] load editor state error:', err)
        return null
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.EDITOR_STATE_PATCH,
    async (
      event,
      req: { workspacePath: string; patch: CollapsedHeadingsPatch }
    ): Promise<{ success: true } | { success: false; error: string }> => {
      try {
        await patchEditorState(req.workspacePath, req.patch)
        // Other windows on the same workspace update their copy; their open
        // editors keep their own folds until the note is reopened.
        sendToWorkspaceWindows(
          req.workspacePath,
          IPC_CHANNELS.EDITOR_STATE_CHANGED,
          { workspacePath: req.workspacePath, patch: req.patch },
          event.sender.id
        )
        return { success: true }
      } catch (err) {
        console.error('[IPC] patch editor state error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to save editor state'
        }
      }
    }
  )
}

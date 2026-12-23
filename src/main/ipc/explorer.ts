// Explorer settings, hidden files, folder icons and favorites, stored in the .maek folder.

import { existsSync } from 'fs'
import { IPC_CHANNELS } from '../../shared/constants'
import type {
  FavoritesData,
  FolderAppearanceData,
  GetExplorerSettingsResult,
  ListHiddenEntriesResult,
  LoadFavoritesResult,
  LoadFolderAppearanceResult,
  SaveFavoritesResult,
  SaveFolderAppearanceResult,
  SetExplorerSettingsRequest,
  SetExplorerSettingsResult
} from '../../shared/types'
import { readExplorerSettings, writeExplorerSettings } from '../fs/explorerSettings'
import { listHiddenEntries } from '../fs/fileSystem'
import {
  loadFavorites,
  loadFolderAppearance,
  saveFavorites,
  saveFolderAppearance
} from '../maek/maekManager'
import type { IpcRegistrar } from '../security/ipc'
import { watchService } from '../workspace/watching'

export function registerExplorerHandlers(ipcMain: IpcRegistrar): void {
  // Per-workspace explorer settings (hidden files)
  ipcMain.handle(
    IPC_CHANNELS.EXPLORER_GET_SETTINGS,
    (_, req: { rootPath: string }): GetExplorerSettingsResult => {
      try {
        return { success: true, settings: readExplorerSettings(req.rootPath) }
      } catch (err) {
        return { success: false, error: err instanceof Error ? err.message : 'Failed to read' }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.EXPLORER_SET_SETTINGS,
    (_, req: SetExplorerSettingsRequest): SetExplorerSettingsResult => {
      try {
        if (!existsSync(req.rootPath)) return { success: false, error: 'Workspace not found' }
        const settings = writeExplorerSettings(req.rootPath, req.settings)
        // Every window on this workspace re-watches with the new hidden policy.
        watchService.applyExplorerSettings(req.rootPath)
        return { success: true, settings }
      } catch (err) {
        console.error('[IPC] set explorer settings error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to save explorer settings'
        }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.EXPLORER_LIST_HIDDEN,
    async (_, req: { rootPath: string }): Promise<ListHiddenEntriesResult> => {
      try {
        if (!existsSync(req.rootPath)) return { success: false, error: 'Workspace not found' }
        const { shownHiddenPaths } = readExplorerSettings(req.rootPath)
        const { entries, truncated } = await listHiddenEntries(req.rootPath, shownHiddenPaths)
        return { success: true, entries, truncated }
      } catch (err) {
        console.error('[IPC] list hidden entries error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to list hidden files'
        }
      }
    }
  )

  // Save folder appearance to .maek/folder-appearance.json
  ipcMain.handle(
    IPC_CHANNELS.FOLDER_APPEARANCE_SAVE,
    async (
      _,
      req: { workspacePath: string; data: FolderAppearanceData }
    ): Promise<SaveFolderAppearanceResult> => {
      try {
        await saveFolderAppearance(req.workspacePath, req.data)
        return { success: true }
      } catch (err) {
        console.error('[IPC] save folder appearance error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to save folder appearance'
        }
      }
    }
  )

  // Load folder appearance from .maek/folder-appearance.json
  ipcMain.handle(
    IPC_CHANNELS.FOLDER_APPEARANCE_LOAD,
    async (_, req: { workspacePath: string }): Promise<LoadFolderAppearanceResult> => {
      try {
        const data = await loadFolderAppearance(req.workspacePath)
        if (!data) {
          return { success: false, error: 'No folder appearance found' }
        }
        return { success: true, data }
      } catch (err) {
        console.error('[IPC] load folder appearance error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to load folder appearance'
        }
      }
    }
  )

  // Save sidebar favorites to .maek/favorites.json
  ipcMain.handle(
    IPC_CHANNELS.FAVORITES_SAVE,
    async (
      _,
      req: { workspacePath: string; data: FavoritesData }
    ): Promise<SaveFavoritesResult> => {
      try {
        await saveFavorites(req.workspacePath, req.data)
        return { success: true }
      } catch (err) {
        console.error('[IPC] save favorites error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to save favorites'
        }
      }
    }
  )

  // Load sidebar favorites from .maek/favorites.json
  ipcMain.handle(
    IPC_CHANNELS.FAVORITES_LOAD,
    async (_, req: { workspacePath: string }): Promise<LoadFavoritesResult> => {
      try {
        const data = await loadFavorites(req.workspacePath)
        if (!data) return { success: false, error: 'No favorites found' }
        return { success: true, data }
      } catch (err) {
        console.error('[IPC] load favorites error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to load favorites'
        }
      }
    }
  )
}

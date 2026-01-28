import { app, shell, BrowserWindow, ipcMain, dialog } from 'electron'
import { join, basename } from 'path'
import { existsSync } from 'fs'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import ElectronStore from 'electron-store'
import icon from '../../resources/icon.png?asset'
import { IPC_CHANNELS } from '../shared/constants'
import { scanDirectory } from './fs/fileSystem'
import type {
  OpenDirectoryResult,
  LastWorkspaceResult,
  OpenWorkspacePathRequest,
  OpenWorkspacePathResult
} from '../shared/types'

// Store schema for session persistence
interface StoreSchema {
  lastWorkspacePath: string | null
}

// Handle ESM/CJS interop for electron-store
const Store = (ElectronStore as unknown as { default: typeof ElectronStore }).default || ElectronStore
const store = new Store<StoreSchema>({
  defaults: { lastWorkspacePath: null }
})

function createWindow(): void {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 900,
    height: 670,
    show: false,
    autoHideMenuBar: true,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 19 },
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.electron')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // IPC test
  ipcMain.on('ping', () => console.log('pong'))

  // IPC Handler: Open Directory Dialog and Scan Files
  ipcMain.handle(IPC_CHANNELS.OPEN_DIRECTORY, async (): Promise<OpenDirectoryResult> => {
    try {
      const result = await dialog.showOpenDialog({
        properties: ['openDirectory'],
        title: 'Select a folder to open',
      })

      // User cancelled the dialog
      if (result.canceled || result.filePaths.length === 0) {
        return { success: false, error: 'cancelled', cancelled: true }
      }

      const rootPath = result.filePaths[0]
      const rootName = basename(rootPath)
      const files = scanDirectory(rootPath)

      // Save to session store for restore on next launch
      store.set('lastWorkspacePath', rootPath)

      return {
        success: true,
        data: { rootPath, rootName, files },
      }
    } catch (error) {
      console.error('[IPC] openDirectory error:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error occurred',
      }
    }
  })

  // IPC Handler: Get last workspace path (with validation)
  ipcMain.handle(
    IPC_CHANNELS.SESSION_GET_LAST_WORKSPACE,
    (): LastWorkspaceResult => {
      const path = store.get('lastWorkspacePath')
      if (!path) return { valid: false, path: null }

      const valid = existsSync(path)
      if (!valid) {
        // Clear invalid path from store
        store.delete('lastWorkspacePath')
      }

      return { valid, path }
    }
  )

  // IPC Handler: Set last workspace path
  ipcMain.handle(
    IPC_CHANNELS.SESSION_SET_LAST_WORKSPACE,
    (_, path: string): void => {
      store.set('lastWorkspacePath', path)
    }
  )

  // IPC Handler: Open workspace by path (no dialog)
  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_OPEN_PATH,
    async (_, req: OpenWorkspacePathRequest): Promise<OpenWorkspacePathResult> => {
      try {
        const { path: rootPath } = req

        if (!existsSync(rootPath)) {
          store.delete('lastWorkspacePath')
          return { success: false, error: 'Path does not exist', invalidPath: true }
        }

        const rootName = basename(rootPath)
        const files = scanDirectory(rootPath)

        return { success: true, data: { rootPath, rootName, files } }
      } catch (error) {
        console.error('[IPC] openWorkspacePath error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error occurred',
        }
      }
    }
  )

  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.

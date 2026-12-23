// App windows and the macOS dock menu that opens them.

import { app, BrowserWindow, Menu, nativeTheme } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import { is } from '@electron-toolkit/utils'
import { existsSync } from 'fs'
import { join } from 'path'
import icon from '../../../resources/icon.png?asset'
import { APP_UI_URL, isAppDocument } from '../../shared/appDocument'
import { BRAND } from '../../shared/brand'
import type { MaekWorkspace, WindowLaunchContext } from '../../shared/types'
import { DEFAULT_APP_SETTINGS, store } from '../appStore'
import { releaseWindowResources } from '../resources'
import { appDocumentUrl, fileAuthority, ipcSecurity } from '../security/appSecurity'
import { getValidLastWorkspacePath, getValidRegisteredWorkspaces } from '../workspace/registry'
import { watchService } from '../workspace/watching'
import { watchForCrashes } from './crashRecovery'
import { requestExternalUrl } from './externalUrls'
import { claimTabSessionRole, releaseTabSessionRole } from './tabSessionRoles'
import {
  getLastFocusedWindowId,
  lastDocumentByWindow,
  setLastFocusedWindowId,
  windowLaunchContexts,
  windowWorkspaceContexts
} from './windowState'

export function resetPageZoom(webContents: Electron.WebContents): void {
  if (webContents.isDestroyed()) return
  webContents.setZoomFactor(1)
}

function getPreferredDockWorkspacePath(): string | null {
  const focusedWindow = BrowserWindow.getFocusedWindow()
  const focusedWindowId = focusedWindow?.webContents.id ?? getLastFocusedWindowId()
  if (focusedWindowId !== null) {
    const focusedWorkspacePath = windowWorkspaceContexts.get(focusedWindowId)
    if (focusedWorkspacePath && existsSync(focusedWorkspacePath)) {
      return focusedWorkspacePath
    }
  }

  const lastWorkspacePath = getValidLastWorkspacePath()
  if (lastWorkspacePath) return lastWorkspacePath

  return getValidRegisteredWorkspaces()[0]?.path ?? null
}

function getDockWorkspaceEntries(): MaekWorkspace[] {
  return getValidRegisteredWorkspaces()
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function rebuildDockMenu(): void {
  if (process.platform !== 'darwin') return

  const workspacePath = getPreferredDockWorkspacePath()
  const workspaceEntries = getDockWorkspaceEntries()

  const workspaceMenuItems: MenuItemConstructorOptions[] =
    workspaceEntries.length > 0
      ? workspaceEntries.map((entry) => ({
          label: entry.name,
          click: () => {
            createWindow({
              launchContext: {
                workspacePath: entry.path,
                targetPath: entry.path,
                targetKind: 'workspace'
              }
            })
          }
        }))
      : [{ label: 'No workspaces available', enabled: false }]

  const dockMenu = Menu.buildFromTemplate([
    {
      label: 'New Window',
      click: () => {
        createWindow(
          workspacePath
            ? {
                launchContext: {
                  workspacePath,
                  targetPath: workspacePath,
                  targetKind: 'workspace'
                }
              }
            : undefined
        )
      }
    },
    { type: 'separator' },
    ...workspaceMenuItems
  ])

  app.dock?.setMenu(dockMenu)
}

export function createWindow(options?: {
  launchContext?: WindowLaunchContext | null
}): BrowserWindow {
  // Determine initial background color based on theme to prevent white flash
  const settings = store.get('appSettings', DEFAULT_APP_SETTINGS)
  const isDark =
    settings.theme === 'dark' || (settings.theme === 'system' && nativeTheme.shouldUseDarkColors)

  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 1100,
    height: 740,
    show: false,
    autoHideMenuBar: true,
    title: BRAND.name,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 13 },
    backgroundColor: isDark ? '#1C1B1A' : '#FFFFFF',
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      additionalArguments: [`--maek-ui-document=${encodeURIComponent(appDocumentUrl)}`],
      sandbox: false
    }
  })

  const windowId = mainWindow.webContents.id
  fileAuthority.registerWindow(windowId, options?.launchContext?.workspacePath ?? null)
  ipcSecurity.register(mainWindow.webContents)
  mainWindow.webContents.on('will-frame-navigate', (event) => {
    if (event.isMainFrame && !isAppDocument(event.url, appDocumentUrl)) event.preventDefault()
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAppDocument(url, appDocumentUrl)) event.preventDefault()
  })
  mainWindow.webContents.on('will-redirect', (event, url, _inPlace, isMainFrame) => {
    if (isMainFrame && !isAppDocument(url, appDocumentUrl)) event.preventDefault()
  })
  windowLaunchContexts.set(windowId, options?.launchContext ?? null)
  const initialWorkspace = options?.launchContext?.workspacePath ?? null
  windowWorkspaceContexts.set(windowId, initialWorkspace)
  if (initialWorkspace) {
    claimTabSessionRole(windowId, initialWorkspace)
  }

  mainWindow.on('focus', () => {
    setLastFocusedWindowId(windowId)
    rebuildDockMenu()
  })

  mainWindow.on('closed', () => {
    releaseWindowResources(windowId)
    const workspaceAtClose = windowWorkspaceContexts.get(windowId) ?? null
    releaseTabSessionRole(windowId, workspaceAtClose)
    watchService.stop(windowId)
    windowLaunchContexts.delete(windowId)
    windowWorkspaceContexts.delete(windowId)
    lastDocumentByWindow.delete(windowId)
    if (getLastFocusedWindowId() === windowId) setLastFocusedWindowId(null)
    rebuildDockMenu()
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.on('did-finish-load', () => {
    resetPageZoom(mainWindow.webContents)
  })

  mainWindow.webContents.on('zoom-changed', (event) => {
    event.preventDefault()
    resetPageZoom(mainWindow.webContents)
  })

  watchForCrashes(mainWindow)

  mainWindow.webContents.setWindowOpenHandler((details) => {
    requestExternalUrl(details.url, mainWindow.webContents.id)
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadURL(APP_UI_URL)
  }

  return mainWindow
}

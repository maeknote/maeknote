// The gate between the renderer and the main process. Handlers register through this file's ipcMain
// only: it accepts requests from the app's own document and checks every path they name.

import { app, ipcMain as rawIpcMain } from 'electron'
import { is } from '@electron-toolkit/utils'
import { join } from 'path'
import { APP_UI_URL } from '../../shared/appDocument'
import { store } from '../appStore'
import { releaseWindowResources } from '../resources'
import { watchService } from '../workspace/watching'
import { FileAuthority } from './fileAuthority'
import { IpcSecurity } from './ipc'
import { IpcFilePolicy } from './ipcPolicy'
import { configureProtectedPaths } from './paths'

export const appDocumentUrl =
  is.dev && process.env['ELECTRON_RENDERER_URL'] ? process.env['ELECTRON_RENDERER_URL'] : APP_UI_URL

export let fileAuthority: FileAuthority
export let filePolicy: IpcFilePolicy

/** Call after the store is open: known workspaces are the first folders the app may touch. */
export function initFileAccess(): void {
  configureProtectedPaths([
    app.getPath('userData'),
    __dirname,
    join(__dirname, '../preload'),
    join(__dirname, '../renderer'),
    ...(app.isPackaged ? [process.resourcesPath] : [])
  ])
  fileAuthority = new FileAuthority(app.getPath('userData'), [
    ...store.get('maekWorkspaces', []).map((workspace) => workspace.path),
    ...store.get('workspaceFolders', []),
    ...[store.get('lastWorkspacePath')].filter((path): path is string => typeof path === 'string')
  ])
  filePolicy = new IpcFilePolicy(fileAuthority, app.getPath('desktop'))
}

export const ipcSecurity = new IpcSecurity(
  appDocumentUrl,
  (owner, closed) => {
    releaseWindowResources(owner)
    watchService.stop(owner)
    if (closed) fileAuthority.closeWindow(owner)
    else fileAuthority.registerWindow(owner, null)
  },
  (owner) => fileAuthority.generation(owner)
)

export const ipcMain = ipcSecurity.registrar(
  rawIpcMain,
  (event, channel, args) => filePolicy.authorize(event, channel, args),
  (event, channel) => filePolicy.sync(event, channel),
  (event, channel, args) => filePolicy.mutation(event, channel, args)
)

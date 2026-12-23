// Runs in an isolated world before the app's own scripts. It hands `window.api` to the app document
// and to nothing else, and turns real user gestures into file permissions.

import { contextBridge, ipcRenderer } from 'electron'
import { APP_UI_URL, isAppDocument } from '../shared/appDocument'
import { IPC_CHANNELS } from '../shared/constants'
import { api } from './api'

const documentArgument = process.argv.find((value) => value.startsWith('--maek-ui-document='))
const expectedDocument = documentArgument
  ? decodeURIComponent(documentArgument.slice('--maek-ui-document='.length))
  : APP_UI_URL
if (
  process.contextIsolated &&
  process.isMainFrame &&
  isAppDocument(window.location.href, expectedDocument)
) {
  // Chromium can commit about:blank without Electron's cancellable navigation
  // events. Install this first, in the isolated world, before app scripts run.
  const navigation = (
    window as Window & {
      navigation?: {
        addEventListener(
          type: 'navigate',
          listener: (event: Event & { destination: { url: string } }) => void,
          options: { capture: boolean }
        ): void
      }
    }
  ).navigation
  navigation?.addEventListener(
    'navigate',
    (event) => {
      if (!isAppDocument(event.destination.url, expectedDocument)) event.preventDefault()
    },
    { capture: true }
  )
  try {
    if (localStorage.getItem('maek-csv-view-migrated') !== '1') {
      const views: unknown = ipcRenderer.sendSync(IPC_CHANNELS.UI_RESTORE_CSV_VIEW)
      if (views && typeof views === 'object')
        for (const [key, value] of Object.entries(views)) {
          if (
            key.startsWith('csv-view:') &&
            typeof value === 'string' &&
            localStorage.getItem(key) === null
          )
            localStorage.setItem(key, value)
        }
      localStorage.setItem('maek-csv-view-migrated', '1')
    }
  } catch {
    /* Editing remains available when browser storage is disabled or full. */
  }
  contextBridge.exposeInMainWorld('api', api)
  // This channel is private to isolated preload. Synthetic DOM events cannot
  // mint filesystem permissions, even if the app UI JavaScript is compromised.
  const recordPaste = (): void => {
    ipcRenderer.sendSync(IPC_CHANNELS.NATIVE_PASTE)
  }
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.isTrusted && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v')
        recordPaste()
    },
    true
  )
  window.addEventListener(
    'paste',
    (event) => {
      if (event.isTrusted) recordPaste()
    },
    true
  )
}

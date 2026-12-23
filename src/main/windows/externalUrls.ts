// Links that leave the app: ask first, then open the browser or another app.

import { BrowserWindow, dialog, shell, webContents } from 'electron'
import type { MessageBoxOptions } from 'electron'
import { DEFAULT_APP_SETTINGS, store } from '../appStore'
import { logDiagnostic } from '../diagnostics/diagnosticsLog'
import { ExternalLinks } from '../externalLinks'

export const externalLinks = new ExternalLinks({
  shouldConfirm: () =>
    store.get('appSettings', DEFAULT_APP_SETTINGS).confirmExternalLinks !== false,
  disableConfirmation: () => {
    const settings = store.get('appSettings', DEFAULT_APP_SETTINGS)
    store.set('appSettings', { ...settings, confirmExternalLinks: false })
  },
  confirm: async (url, ownerId) => {
    const sender = ownerId === undefined ? undefined : webContents.fromId(ownerId)
    const owner = sender ? BrowserWindow.fromWebContents(sender) : BrowserWindow.getFocusedWindow()
    const options: MessageBoxOptions = {
      type: 'question',
      title: 'Open external link',
      message: 'Open this link outside Maek Note?',
      detail: `${url}\n\nThis opens your browser or another app. Information included in the URL may be sent to the destination. HTML pages can also open links through scripts.`,
      buttons: ['Open', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      checkboxLabel: "Don't ask again for external links",
      checkboxChecked: false,
      noLink: true
    }
    const result = await (owner && !owner.isDestroyed()
      ? dialog.showMessageBox(owner, options)
      : dialog.showMessageBox(options))
    return { open: result.response === 0, dontAskAgain: result.checkboxChecked }
  },
  open: (url) => shell.openExternal(url)
})

export function requestExternalUrl(value: string, ownerId?: number): void {
  void externalLinks.open(value, ownerId).catch(() => {
    logDiagnostic({ category: 'external-link-error', message: 'Failed to open external link' })
  })
}

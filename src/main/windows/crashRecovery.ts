// Records why a window crashed, hung or failed to load, and offers to reload it.

import { BrowserWindow, dialog } from 'electron'
import { BRAND } from '../../shared/brand'
import { logDiagnostic } from '../diagnostics/diagnosticsLog'
import { xlsxPreviewSupervisor } from '../preview/xlsx/supervisor'
import { isQuitting, lastDocumentByWindow } from './windowState'

/**
 * A renderer that terminates cannot run the React fallback, so the main
 * process records the reason and offers an explicit reload. We never reload
 * automatically: a crash loop would otherwise repeat on the same document.
 */
export function watchForCrashes(window: BrowserWindow): void {
  const windowId = window.webContents.id
  const currentFormat = (): { format: string | null; byteCount: number | null } => ({
    format: lastDocumentByWindow.get(windowId)?.format ?? null,
    byteCount: lastDocumentByWindow.get(windowId)?.byteCount ?? null
  })

  let recoveryPending = false
  window.webContents.on('render-process-gone', (_event, details) => {
    xlsxPreviewSupervisor.disposeOwner(windowId)
    logDiagnostic({
      category: 'render-process-gone',
      windowId,
      reason: details.reason,
      exitCode: details.exitCode,
      ...currentFormat()
    })
    if (details.reason === 'clean-exit' || window.isDestroyed() || isQuitting() || recoveryPending)
      return
    recoveryPending = true
    void dialog
      .showMessageBox(window, {
        type: 'error',
        buttons: ['Reload', 'Close Window'],
        defaultId: 0,
        cancelId: 1,
        title: `${BRAND.name} stopped responding`,
        message: 'The editor view crashed.',
        detail: `Reason: ${details.reason}. Saved work is on disk. Unsaved edits may be lost. Reload to recover the window.`
      })
      .then((choice) => {
        if (window.isDestroyed()) return
        if (choice.response === 0) window.webContents.reload()
        else window.close()
      })
      .catch(() => {})
      .finally(() => {
        recoveryPending = false
      })
  })

  window.webContents.on('unresponsive', () => {
    logDiagnostic({ category: 'renderer-unresponsive', windowId, ...currentFormat() })
  })

  window.webContents.on('responsive', () => {
    logDiagnostic({ category: 'renderer-responsive', windowId })
  })

  window.webContents.on('did-fail-load', (_event, errorCode, errorDescription, url, isMain) => {
    if (!isMain) return
    logDiagnostic({
      category: 'did-fail-load',
      windowId,
      errorCode,
      message: errorDescription,
      url
    })
  })
}

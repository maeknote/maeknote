// Errors, crashes and slow loads reported by the renderer. The logger redacts and rate-limits them.

import { IPC_CHANNELS } from '../../shared/constants'
import type { DiagnosticsRecordRequest } from '../../shared/types'
import { logDiagnostic } from '../diagnostics/diagnosticsLog'
import type { IpcRegistrar } from '../security/ipc'
import { lastDocumentByWindow } from '../windows/windowState'
import { watchService } from '../workspace/watching'

export function registerDiagnosticsHandlers(ipcMain: IpcRegistrar): void {
  ipcMain.on(IPC_CHANNELS.DIAGNOSTICS_RECORD, (event, request: DiagnosticsRecordRequest) => {
    try {
      const windowId = event.sender.id
      if (request.category === 'document-opened') {
        lastDocumentByWindow.set(windowId, {
          format: typeof request.format === 'string' ? request.format.slice(0, 32) : null,
          byteCount:
            typeof request.byteCount === 'number' &&
            Number.isFinite(request.byteCount) &&
            request.byteCount >= 0
              ? request.byteCount
              : null
        })
      }
      logDiagnostic({
        ...request,
        windowId,
        ...(request.category === 'external-sync' ? watchService.getDiagnosticContext(windowId) : {})
      })
    } catch {
      // Never let a diagnostics record disrupt the renderer.
    }
  })
}

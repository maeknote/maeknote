import {
  createPreviewTabOpenPayload,
  createUnsupportedTabOpenPayload,
  toTabOpenPayload
} from './readFileView'
import { recordDocumentOpened } from '@renderer/shared/diagnostics/diagnostics'
import type { TabOpenPayload } from '../types'

export async function resolveTabOpenPayload(filePath: string): Promise<TabOpenPayload | null> {
  const viewKindResult = await window.api.getFileViewKind(filePath)
  if (!viewKindResult.success) return null

  if (viewKindResult.viewKind === 'editor') {
    const readResult = await window.api.readFile(filePath)
    if (!readResult.success) return null
    if (readResult.kind === 'markdown' || readResult.kind === 'text')
      recordDocumentOpened(readResult.kind, readResult.size)
    return toTabOpenPayload(readResult)
  }

  if (viewKindResult.viewKind === 'preview') {
    recordDocumentOpened(viewKindResult.previewFormat, 0)
    return createPreviewTabOpenPayload(viewKindResult.previewFormat)
  }

  return createUnsupportedTabOpenPayload()
}

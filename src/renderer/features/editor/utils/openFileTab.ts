import {
  createPreviewTabOpenPayload,
  createUnsupportedTabOpenPayload,
  toTabOpenPayload
} from './readFileView'
import type { TabOpenPayload } from '../types'

export async function resolveTabOpenPayload(filePath: string): Promise<TabOpenPayload | null> {
  const viewKindResult = await window.api.getFileViewKind(filePath)
  if (!viewKindResult.success) return null

  if (viewKindResult.viewKind === 'editor') {
    const readResult = await window.api.readFile(filePath)
    if (!readResult.success) return null
    return toTabOpenPayload(readResult)
  }

  if (viewKindResult.viewKind === 'preview') {
    return createPreviewTabOpenPayload(viewKindResult.previewFormat)
  }

  return createUnsupportedTabOpenPayload()
}

import type { ReadFileResult } from '@shared/types'
import type { PreviewFormat, TabOpenPayload } from '../types'
import { createEmptyTabOpenPayload, splitFrontmatter } from './frontmatter'

export function toTabOpenPayload(result: Extract<ReadFileResult, { success: true }>): TabOpenPayload {
  if (result.kind === 'markdown') {
    return splitFrontmatter(result.content)
  }

  return createUnsupportedTabOpenPayload()
}

export function createUnsupportedTabOpenPayload(): TabOpenPayload {
  return { ...createEmptyTabOpenPayload(), viewKind: 'unsupported' }
}

export function createPreviewTabOpenPayload(format: PreviewFormat): TabOpenPayload {
  return {
    ...createEmptyTabOpenPayload(),
    viewKind: 'preview',
    previewFormat: format
  }
}

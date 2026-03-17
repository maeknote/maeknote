import type { ReadFileResult } from '@shared/types'
import type { TabViewKind } from '../types'

interface TabOpenPayload {
  content: string
  viewKind: TabViewKind
}

export function toTabOpenPayload(result: Extract<ReadFileResult, { success: true }>): TabOpenPayload {
  if (result.kind === 'markdown') {
    return { content: result.content, viewKind: 'editor' }
  }

  return { content: '', viewKind: 'unsupported' }
}

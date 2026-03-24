import type { ReadFileResult } from '@shared/types'
import type { TabOpenPayload } from '../types'
import { createEmptyTabOpenPayload, splitFrontmatter } from './frontmatter'

export function toTabOpenPayload(result: Extract<ReadFileResult, { success: true }>): TabOpenPayload {
  if (result.kind === 'markdown') {
    return splitFrontmatter(result.content)
  }

  return { ...createEmptyTabOpenPayload(), viewKind: 'unsupported' }
}

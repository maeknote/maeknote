import type { ReadFileResult } from '@shared/types'
import type { PreviewFormat, TabOpenPayload } from '../types'
import { createEmptyTabOpenPayload, splitFrontmatter } from './frontmatter'
import type { MarkdownAdmissionFailure } from '@shared/documentAdmission'

export function createBlockedTabOpenPayload(
  reason: MarkdownAdmissionFailure
): Extract<TabOpenPayload, { viewKind: 'blocked' }> {
  return {
    viewKind: 'blocked',
    previewFormat: null,
    blockedReason: reason,
    bodyContent: '',
    frontmatter: createEmptyTabOpenPayload().frontmatter,
    diskFileContent: '',
    diskBaseline: null
  }
}

export function toTabOpenPayload(
  result: Extract<ReadFileResult, { success: true }>
): TabOpenPayload {
  if (result.kind === 'markdown' || result.kind === 'text') {
    return splitFrontmatter(result.content, result.baseline)
  }

  if (result.kind === 'blocked') {
    return createBlockedTabOpenPayload(result.reason)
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

/**
 * Build a `TabOpenPayload` for a database folder. Database tabs have no markdown
 * body or frontmatter — the table view hook pulls schema and rows on its own.
 */
export function createDatabaseTabOpenPayload(): TabOpenPayload {
  return { ...createEmptyTabOpenPayload(), viewKind: 'database' }
}

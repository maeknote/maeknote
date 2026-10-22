import type { ReadFileResult } from '@shared/types'
import type { PreviewFormat, TabOpenPayload } from '../types'
import { createEmptyTabOpenPayload, splitFrontmatter } from './frontmatter'

export function toTabOpenPayload(
  result: Extract<ReadFileResult, { success: true }>
): TabOpenPayload {
  if (result.kind === 'markdown') {
    return splitFrontmatter(result.content, result.baseline)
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

export async function createMeetingTabOpenPayload(
  meetingFolderPath: string
): Promise<TabOpenPayload | null> {
  const meetingNotePath = `${meetingFolderPath}/note.md`
  const result = await window.api.readFile(meetingNotePath)
  if (!result.success || result.kind !== 'markdown') return null

  return {
    ...toTabOpenPayload(result),
    viewKind: 'meeting',
    meetingNotePath
  }
}

export function createWorkspaceSettingsTabOpenPayload(): TabOpenPayload {
  return { ...createEmptyTabOpenPayload(), viewKind: 'workspace-settings' }
}

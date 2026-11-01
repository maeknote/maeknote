import { isCsvDirty } from '@renderer/features/spreadsheet'
import { parseDocument } from 'yaml'
import {
  composeMarkdownFile as composeSharedMarkdownFile,
  splitMarkdownFile
} from '@shared/frontmatter'
import type { FileBaseline } from '@shared/types'
import type { FrontmatterState, LineEnding, TabItem, TabOpenPayload } from '../types'
import { assessMarkdownContent } from '@shared/documentAdmission'

/** Admission uses the complete proposed file, including the current frontmatter bytes. */
export function assessEditableContent(
  tab: TabItem,
  bodyContent = tab.bodyContent,
  frontmatterRaw = tab.frontmatter.raw
) {
  return assessMarkdownContent(
    composeMarkdownFile(
      frontmatterRaw,
      bodyContent,
      tab.frontmatter.lineEnding,
      tab.frontmatter.bodySeparator,
      tab.frontmatter.bom
    )
  )
}

export function validateFrontmatterYaml(frontmatterRaw: string | null): string | null {
  if (frontmatterRaw === null) return null

  const parsed = parseDocument(frontmatterRaw)
  if (parsed.errors.length === 0) return null

  return parsed.errors.map((error) => error.message).join(' ')
}

export function createEmptyFrontmatterState(lineEnding: LineEnding = '\n'): FrontmatterState {
  return {
    hasFrontmatter: false,
    raw: null,
    savedRaw: null,
    expanded: false,
    validationError: null,
    lineEnding,
    viewMode: 'properties'
  }
}

export function splitFrontmatter(
  rawFile: string,
  diskBaseline: FileBaseline | null = null
): Extract<TabOpenPayload, { viewKind: 'editor' }> {
  const split = splitMarkdownFile(rawFile)
  const base = {
    viewKind: 'editor' as const,
    previewFormat: null,
    diskFileContent: rawFile,
    diskBaseline
  }

  if (split.frontmatterRaw === null) {
    return {
      ...base,
      bodyContent: split.body,
      frontmatter: createEmptyFrontmatterState(split.lineEnding)
    }
  }

  return {
    ...base,
    bodyContent: split.body,
    frontmatter: {
      hasFrontmatter: true,
      raw: split.frontmatterRaw,
      savedRaw: split.frontmatterRaw,
      expanded: false,
      validationError: validateFrontmatterYaml(split.frontmatterRaw),
      lineEnding: split.lineEnding,
      bodySeparator: split.bodySeparator,
      bom: split.bom,
      viewMode: 'properties'
    }
  }
}

/**
 * Compose a note file. Pass the frontmatter's recorded `bodySeparator` to keep
 * the bytes between the closing fence and the body unchanged.
 */
export function composeMarkdownFile(
  frontmatterRaw: string | null,
  body: string,
  lineEnding: LineEnding = '\n',
  bodySeparator?: string,
  bom?: string
): string {
  return composeSharedMarkdownFile(frontmatterRaw, body, lineEnding, bodySeparator, bom)
}

export function createEmptyTabOpenPayload(): Extract<TabOpenPayload, { viewKind: 'editor' }> {
  return {
    bodyContent: '',
    frontmatter: createEmptyFrontmatterState(),
    viewKind: 'editor',
    previewFormat: null,
    diskFileContent: '',
    diskBaseline: null
  }
}

export function isTabDirty(tab: TabItem): boolean {
  if (tab.previewFormat === 'csv') return isCsvDirty(tab.id)
  if (!isEditableMarkdownTab(tab)) return false
  return (
    tab.bodyContent !== tab.savedBodyContent || tab.frontmatter.raw !== tab.frontmatter.savedRaw
  )
}

export function isEditableMarkdownTab(
  tab: TabItem
): tab is Extract<TabItem, { viewKind: 'editor' }> {
  return tab.viewKind === 'editor'
}

export function getTabSavePath(tab: TabItem): string {
  return tab.id
}

export function getTabFileContent(tab: TabItem): string {
  return composeMarkdownFile(
    tab.frontmatter.raw,
    tab.bodyContent,
    tab.frontmatter.lineEnding,
    tab.frontmatter.bodySeparator,
    tab.frontmatter.bom
  )
}

/**
 * Returns true when the tab's current state represents an actual user edit relative to the
 * on-disk file — not just a Tiptap parse/serialize normalization difference.
 *
 * `diskNormalizedBody` is captured in EditorPane onCreate by feeding the disk body through
 * Tiptap once and capturing the round-trip result. After that, comparing `bodyContent` to
 * `diskNormalizedBody` reveals whether the user has actually changed the document.
 *
 * Falls back to `savedBodyContent` when `diskNormalizedBody` has not been populated yet
 * (e.g. between a `reloadContent` and the next `setContent` cycle).
 */
export function hasSemanticChangeFromDisk(tab: TabItem): boolean {
  if (!isEditableMarkdownTab(tab)) return false
  const baseline = tab.diskNormalizedBody !== '' ? tab.diskNormalizedBody : tab.savedBodyContent
  if (tab.bodyContent !== baseline) return true
  if (tab.frontmatter.raw !== tab.frontmatter.savedRaw) return true
  return false
}

export function getFrontmatterLineCount(frontmatterRaw: string | null): number {
  if (!frontmatterRaw) return 0
  return frontmatterRaw.split(/\r?\n/).length
}

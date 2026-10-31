import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import {
  getHeadingSectionRange,
  getHiddenBlocks,
  getTopLevelBlocks,
  isCollapsibleHeadingBlock,
  type HeadingFold
} from './sectionRanges'

export function buildHeadingKey(level: number, text: string, occurrenceIndex: number): string {
  return `h${level}:${text}:${occurrenceIndex}`
}

export function buildDocumentHeadingKeyMap(doc: ProseMirrorNode): Map<number, string> {
  const blocks = getTopLevelBlocks(doc)
  const keyMap = new Map<number, string>()
  const occurrenceCounts = new Map<string, number>()

  for (const block of blocks) {
    if (!isCollapsibleHeadingBlock(block)) continue

    const text = block.node.textContent.trim()
    const baseKey = `h${block.level}:${text}`
    const count = occurrenceCounts.get(baseKey) ?? 0
    occurrenceCounts.set(baseKey, count + 1)

    keyMap.set(block.from, buildHeadingKey(block.level, text, count))
  }

  return keyMap
}

// A heading key always ends in `:<occurrence>`, so a `+<count>` suffix is unambiguous.
const PARTIAL_FOLD_KEY = /^(.*:\d+)\+(\d+)$/

/**
 * Persisted key of a fold: the heading key, plus `+n` when the fold hides only
 * the first `n` blocks of its section (lines were added below the folded
 * heading). Plain heading keys keep folds written by older versions valid.
 */
export function buildFoldKeys(doc: ProseMirrorNode, folds: HeadingFold[]): string[] {
  if (folds.length === 0) return []

  const keyMap = buildDocumentHeadingKeyMap(doc)
  const keys: string[] = []

  for (const fold of folds) {
    const key = keyMap.get(fold.headingPos)
    const section = getHeadingSectionRange(doc, fold.headingPos)
    if (!key || !section) continue
    const hiddenCount = getHiddenBlocks(section, fold).length
    keys.push(hiddenCount === section.contentBlocks.length ? key : `${key}+${hiddenCount}`)
  }

  return keys
}

/** Folds of `doc` named by persisted keys, in document order. */
export function resolveKeysToFolds(
  doc: ProseMirrorNode,
  keys: string[]
): Array<{ headingPos: number; hiddenBlockCount?: number }> {
  if (keys.length === 0) return []

  const wanted = new Map<string, number | undefined>()
  for (const key of keys) {
    const partial = PARTIAL_FOLD_KEY.exec(key)
    if (partial) wanted.set(partial[1], Number(partial[2]))
    else wanted.set(key, undefined)
  }

  const folds: Array<{ headingPos: number; hiddenBlockCount?: number }> = []
  for (const [pos, key] of buildDocumentHeadingKeyMap(doc)) {
    if (!wanted.has(key)) continue
    const hiddenBlockCount = wanted.get(key)
    folds.push(
      hiddenBlockCount === undefined ? { headingPos: pos } : { headingPos: pos, hiddenBlockCount }
    )
  }

  return folds
}

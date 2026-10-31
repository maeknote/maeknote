import type { Node as ProseMirrorNode } from '@tiptap/pm/model'

export interface TopLevelBlockInfo {
  index: number
  from: number
  to: number
  contentFrom: number
  contentTo: number
  node: ProseMirrorNode
  level?: 1 | 2 | 3
}

export interface HeadingBlockInfo extends TopLevelBlockInfo {
  level: 1 | 2 | 3
}

export interface HeadingSectionRange {
  heading: HeadingBlockInfo
  contentBlocks: TopLevelBlockInfo[]
  contentFrom: number | null
  contentTo: number | null
}

/**
 * Top-level blocks and heading sections of one document, computed once.
 * `sectionEnd[i]` is the exclusive block index where the section of the
 * heading at block `i` ends (the next heading of the same or higher level).
 */
interface HeadingSectionIndex {
  blocks: TopLevelBlockInfo[]
  indexByPos: Map<number, number>
  sectionEnd: Int32Array
}

// ProseMirror documents are immutable, so an index keyed by the document stays
// valid for that document and is dropped together with it.
const sectionIndexCache = new WeakMap<ProseMirrorNode, HeadingSectionIndex>()

function headingLevel(node: ProseMirrorNode): 1 | 2 | 3 | undefined {
  return node.type.name === 'heading' &&
    (node.attrs.level === 1 || node.attrs.level === 2 || node.attrs.level === 3)
    ? (node.attrs.level as 1 | 2 | 3)
    : undefined
}

function buildSectionIndex(doc: ProseMirrorNode): HeadingSectionIndex {
  const blocks: TopLevelBlockInfo[] = []
  const indexByPos = new Map<number, number>()

  doc.forEach((node, offset, index) => {
    const from = offset
    const to = from + node.nodeSize
    blocks.push({
      index,
      from,
      to,
      contentFrom: from + 1,
      contentTo: to - 1,
      node,
      level: headingLevel(node)
    })
    indexByPos.set(from, index)
  })

  // Open headings form a stack of strictly increasing levels. A new heading
  // closes every open heading of the same or deeper level.
  const sectionEnd = new Int32Array(blocks.length).fill(blocks.length)
  const open: number[] = []
  for (let index = 0; index < blocks.length; index += 1) {
    const level = blocks[index].level
    if (level === undefined) continue
    while (open.length > 0 && (blocks[open[open.length - 1]].level as number) >= level) {
      sectionEnd[open.pop() as number] = index
    }
    open.push(index)
  }

  return { blocks, indexByPos, sectionEnd }
}

function getSectionIndex(doc: ProseMirrorNode): HeadingSectionIndex {
  let index = sectionIndexCache.get(doc)
  if (!index) {
    index = buildSectionIndex(doc)
    sectionIndexCache.set(doc, index)
  }
  return index
}

/** Top-level blocks of `doc`. The returned array is shared; do not mutate it. */
export function getTopLevelBlocks(doc: ProseMirrorNode): TopLevelBlockInfo[] {
  return getSectionIndex(doc).blocks
}

export function isCollapsibleHeadingBlock(block: TopLevelBlockInfo): block is HeadingBlockInfo {
  if (block.node.type.name !== 'heading') {
    return false
  }

  const level = block.node.attrs.level
  return level === 1 || level === 2 || level === 3
}

/** True when `headingPos` starts a top-level heading block with a section. */
export function isHeadingSectionStart(doc: ProseMirrorNode, headingPos: number): boolean {
  const { blocks, indexByPos } = getSectionIndex(doc)
  const index = indexByPos.get(headingPos)
  return index !== undefined && isCollapsibleHeadingBlock(blocks[index])
}

export function getHeadingSectionRange(
  doc: ProseMirrorNode,
  headingPos: number
): HeadingSectionRange | null {
  const { blocks, indexByPos, sectionEnd } = getSectionIndex(doc)
  const headingIndex = indexByPos.get(headingPos)

  if (headingIndex === undefined) {
    return null
  }

  const headingBlock = blocks[headingIndex]
  if (!isCollapsibleHeadingBlock(headingBlock)) {
    return null
  }

  const contentBlocks = blocks.slice(headingIndex + 1, sectionEnd[headingIndex])

  return {
    heading: headingBlock,
    contentBlocks,
    contentFrom: contentBlocks[0]?.from ?? null,
    contentTo: contentBlocks.at(-1)?.to ?? null
  }
}

/**
 * A folded heading. `hiddenTo` is where its hidden content ends, fixed when
 * the heading is folded, so lines added below a folded heading (Enter on it)
 * stay visible until it is folded again. Markdown has no section end marker:
 * those lines still belong to the section.
 */
export interface HeadingFold {
  headingPos: number
  hiddenTo: number
}

/** Content blocks a fold hides: the leading blocks that end by `hiddenTo`. */
export function getHiddenBlocks(
  section: HeadingSectionRange,
  fold: HeadingFold
): TopLevelBlockInfo[] {
  const blocks = section.contentBlocks
  let count = 0
  while (count < blocks.length && blocks[count].to <= fold.hiddenTo) count += 1
  return count === blocks.length ? blocks : blocks.slice(0, count)
}

/** The last block boundary of the section at or before `pos` (the heading end if none). */
export function clampToSectionBoundary(section: HeadingSectionRange, pos: number): number {
  let boundary = section.heading.to
  for (const block of section.contentBlocks) {
    if (block.to > pos) break
    boundary = block.to
  }
  return boundary
}

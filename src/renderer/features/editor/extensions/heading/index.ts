import { Heading } from '@tiptap/extension-heading'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction
} from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import {
  clampToSectionBoundary,
  getHeadingSectionRange,
  getHiddenBlocks,
  getTopLevelBlocks,
  isCollapsibleHeadingBlock,
  type HeadingFold
} from './sectionRanges'

export type { HeadingFold } from './sectionRanges'

/** A persisted fold. Without `hiddenBlockCount` it hides the whole section. */
export interface RestoredHeadingFold {
  headingPos: number
  hiddenBlockCount?: number
}

interface HeadingCollapsePluginState {
  /** Sorted by heading position. */
  folds: HeadingFold[]
  /** Heading positions of `folds`; the same array while they do not move. */
  collapsedHeadingPositions: number[]
  /** Built for the current document and folds; reused until either changes. */
  decorations: DecorationSet
}

interface HeadingToggleMeta {
  type: 'toggle'
  headingPos: number
}

interface HeadingRestoreMeta {
  type: 'restore'
  folds: RestoredHeadingFold[]
}

type HeadingPluginMeta = HeadingToggleMeta | HeadingRestoreMeta

export const HEADING_TOGGLE_PLUGIN_KEY = new PluginKey<HeadingCollapsePluginState>(
  'collapsibleHeading'
)

function samePositions(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((position, index) => position === b[index])
}

function sameFolds(a: HeadingFold[], b: HeadingFold[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (fold, index) =>
        fold.headingPos === b[index].headingPos && fold.hiddenTo === b[index].hiddenTo
    )
  )
}

function findFold(state: EditorState, headingPos: number): HeadingFold | null {
  const folds = HEADING_TOGGLE_PLUGIN_KEY.getState(state)?.folds ?? []
  return folds.find((fold) => fold.headingPos === headingPos) ?? null
}

/** Fold a heading, hiding its whole section or only its first `hiddenBlockCount` blocks. */
function createFold(
  doc: ProseMirrorNode,
  headingPos: number,
  hiddenBlockCount?: number
): HeadingFold | null {
  const section = getHeadingSectionRange(doc, headingPos)
  if (!section) return null
  const blocks = section.contentBlocks
  const count =
    hiddenBlockCount === undefined
      ? blocks.length
      : Math.min(Math.max(0, Math.floor(hiddenBlockCount)), blocks.length)
  return { headingPos, hiddenTo: count === 0 ? section.heading.to : blocks[count - 1].to }
}

/** Maps folds through an edit. Returns the same array when nothing moved. */
function mapFolds(doc: ProseMirrorNode, folds: HeadingFold[], tr: Transaction): HeadingFold[] {
  if (folds.length === 0 || !tr.docChanged) return folds
  const next: HeadingFold[] = []

  for (const fold of folds) {
    const mapped = tr.mapping.mapResult(fold.headingPos, 1)
    if (mapped.deleted || next.some((other) => other.headingPos === mapped.pos)) continue
    const section = getHeadingSectionRange(doc, mapped.pos)
    if (!section) continue

    // Content inserted right at the end of the hidden part (-1) stays visible.
    const hiddenTo = clampToSectionBoundary(section, tr.mapping.map(fold.hiddenTo, -1))
    next.push(
      mapped.pos === fold.headingPos && hiddenTo === fold.hiddenTo
        ? fold
        : { headingPos: mapped.pos, hiddenTo }
    )
  }

  return sameFolds(folds, next) ? folds : next
}

function toggleFold(doc: ProseMirrorNode, folds: HeadingFold[], headingPos: number): HeadingFold[] {
  if (folds.some((fold) => fold.headingPos === headingPos)) {
    return folds.filter((fold) => fold.headingPos !== headingPos)
  }
  const fold = createFold(doc, headingPos)
  if (!fold) return folds
  return [...folds, fold].sort((a, b) => a.headingPos - b.headingPos)
}

function restoreFolds(doc: ProseMirrorNode, restored: RestoredHeadingFold[]): HeadingFold[] {
  const folds: HeadingFold[] = []
  for (const { headingPos, hiddenBlockCount } of restored) {
    if (folds.some((fold) => fold.headingPos === headingPos)) continue
    const fold = createFold(doc, headingPos, hiddenBlockCount)
    if (fold) folds.push(fold)
  }
  return folds.sort((a, b) => a.headingPos - b.headingPos)
}

function moveSelectionOutOfCollapsedContent(view: EditorView, headingPos: number): void {
  const section = getHeadingSectionRange(view.state.doc, headingPos)
  if (!section || section.contentFrom === null || section.contentTo === null) {
    return
  }

  const { selection } = view.state
  const intersectsHiddenContent =
    selection.from < section.contentTo && selection.to > section.contentFrom

  if (!intersectsHiddenContent) {
    return
  }

  const transaction = view.state.tr
    .setSelection(TextSelection.create(view.state.doc, headingPos + 1))
    .scrollIntoView()

  view.dispatch(transaction)
}

function toggleHeadingSection(view: EditorView, headingPos: number): void {
  if (!findFold(view.state, headingPos)) {
    moveSelectionOutOfCollapsedContent(view, headingPos)
  }

  view.dispatch(
    view.state.tr.setMeta(HEADING_TOGGLE_PLUGIN_KEY, {
      type: 'toggle',
      headingPos
    } satisfies HeadingToggleMeta)
  )
}

/**
 * Enter at the end of a folded heading opens a line below its hidden content
 * instead of inside it, so writing continues after the fold.
 */
export function insertLineBelowFold(
  state: EditorState,
  dispatch?: (tr: Transaction) => void
): boolean {
  const { selection } = state
  if (!(selection instanceof TextSelection) || !selection.empty) return false
  const { $from } = selection
  if ($from.depth !== 1 || $from.parentOffset !== $from.parent.content.size) return false
  const fold = findFold(state, $from.before())
  const paragraph = state.schema.nodes.paragraph
  if (!fold || !paragraph) return false

  if (dispatch) {
    const tr = state.tr.insert(fold.hiddenTo, paragraph.create())
    dispatch(tr.setSelection(TextSelection.create(tr.doc, fold.hiddenTo + 1)).scrollIntoView())
  }
  return true
}

/**
 * Backspace at the start of the block right after a fold's hidden content
 * would join it into text the user cannot see. Instead an empty block is
 * removed and the cursor moves to the end of the folded heading.
 */
export function backspaceToFoldedHeading(
  state: EditorState,
  dispatch?: (tr: Transaction) => void
): boolean {
  const { selection } = state
  if (!(selection instanceof TextSelection) || !selection.empty) return false
  const { $from } = selection
  if ($from.depth !== 1 || $from.parentOffset !== 0) return false
  const blockPos = $from.before()
  // Folds are sorted, so the first match is the outermost (visible) heading.
  const fold = HEADING_TOGGLE_PLUGIN_KEY.getState(state)?.folds.find((candidate) => {
    const heading = state.doc.nodeAt(candidate.headingPos)
    return (
      candidate.hiddenTo === blockPos &&
      heading !== null &&
      candidate.headingPos + heading.nodeSize < blockPos
    )
  })
  if (!fold) return false

  if (dispatch) {
    const heading = state.doc.nodeAt(fold.headingPos) as ProseMirrorNode
    const tr = state.tr
    if ($from.parent.content.size === 0) tr.delete(blockPos, blockPos + $from.parent.nodeSize)
    tr.setSelection(TextSelection.create(tr.doc, fold.headingPos + heading.nodeSize - 1))
    dispatch(tr.scrollIntoView())
  }
  return true
}

function createToggleButton(
  view: EditorView,
  headingPos: number,
  collapsed: boolean
): HTMLButtonElement {
  const button = document.createElement('button')
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')

  button.type = 'button'
  button.className = 'maek-heading-toggle'
  button.contentEditable = 'false'
  button.dataset.state = collapsed ? 'collapsed' : 'expanded'
  button.setAttribute('aria-label', collapsed ? 'Expand section' : 'Collapse section')
  button.setAttribute('aria-expanded', collapsed ? 'false' : 'true')

  icon.setAttribute('viewBox', '0 0 12 12')
  icon.setAttribute('aria-hidden', 'true')
  icon.classList.add('maek-heading-toggle-icon')

  path.setAttribute('d', 'M4 2.5L7.5 6L4 9.5')
  path.setAttribute('fill', 'none')
  path.setAttribute('stroke', 'currentColor')
  path.setAttribute('stroke-linecap', 'round')
  path.setAttribute('stroke-linejoin', 'round')
  path.setAttribute('stroke-width', '1.4')

  icon.append(path)
  button.append(icon)

  button.addEventListener('mousedown', (event) => {
    event.preventDefault()
  })

  button.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    toggleHeadingSection(view, headingPos)
  })

  return button
}

function buildHeadingDecorations(doc: ProseMirrorNode, folds: HeadingFold[]): DecorationSet {
  const decorations: Decoration[] = []
  const foldedPositions = new Set(folds.map((fold) => fold.headingPos))
  const hiddenBlocks = new Set<number>()

  for (const block of getTopLevelBlocks(doc)) {
    if (!isCollapsibleHeadingBlock(block)) {
      continue
    }

    const isCollapsed = foldedPositions.has(block.from)

    decorations.push(
      Decoration.widget(
        block.contentFrom,
        (view) => createToggleButton(view, block.from, isCollapsed),
        {
          side: -1,
          key: `heading-toggle-${block.from}-${isCollapsed ? 'collapsed' : 'expanded'}`,
          ignoreSelection: true,
          stopEvent: () => true
        }
      )
    )
  }

  for (const fold of folds) {
    const section = getHeadingSectionRange(doc, fold.headingPos)
    if (!section) {
      continue
    }

    for (const contentBlock of getHiddenBlocks(section, fold)) {
      if (hiddenBlocks.has(contentBlock.from)) {
        continue
      }

      hiddenBlocks.add(contentBlock.from)
      decorations.push(
        Decoration.node(
          contentBlock.from,
          contentBlock.to,
          {
            class: 'maek-collapsed-heading-content'
          },
          {
            hiddenByHeading: fold.headingPos
          }
        )
      )
    }
  }

  return DecorationSet.create(doc, decorations)
}

function createCollapsibleHeadingPlugin(): Plugin<HeadingCollapsePluginState> {
  const withFolds = (
    previous: HeadingCollapsePluginState | null,
    doc: ProseMirrorNode,
    folds: HeadingFold[],
    docChanged: boolean
  ): HeadingCollapsePluginState => {
    if (previous && !docChanged && previous.folds === folds) return previous
    const positions = folds.map((fold) => fold.headingPos)
    return {
      folds,
      collapsedHeadingPositions:
        previous && samePositions(previous.collapsedHeadingPositions, positions)
          ? previous.collapsedHeadingPositions
          : positions,
      decorations: buildHeadingDecorations(doc, folds)
    }
  }

  return new Plugin<HeadingCollapsePluginState>({
    key: HEADING_TOGGLE_PLUGIN_KEY,
    state: {
      init: (_config, state) => withFolds(null, state.doc, [], true),
      apply(tr, pluginState) {
        let folds = mapFolds(tr.doc, pluginState.folds, tr)
        const meta = tr.getMeta(HEADING_TOGGLE_PLUGIN_KEY) as HeadingPluginMeta | undefined

        if (meta?.type === 'restore') {
          const restored = restoreFolds(tr.doc, meta.folds)
          if (!sameFolds(folds, restored)) folds = restored
        } else if (meta?.type === 'toggle') {
          folds = toggleFold(tr.doc, folds, meta.headingPos)
        }

        return withFolds(pluginState, tr.doc, folds, tr.docChanged)
      }
    },
    props: {
      decorations(state) {
        return HEADING_TOGGLE_PLUGIN_KEY.getState(state)?.decorations ?? DecorationSet.empty
      }
    }
  })
}

export const MaekHeading = Heading.extend({
  addOptions() {
    const parentOptions = this.parent?.()

    return {
      ...parentOptions,
      levels: [1, 2, 3],
      HTMLAttributes: parentOptions?.HTMLAttributes ?? {}
    }
  },

  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      Enter: ({ editor }) => insertLineBelowFold(editor.state, editor.view.dispatch),
      // Only near a fold; an input rule typed there is still undone first.
      Backspace: ({ editor }) =>
        backspaceToFoldedHeading(editor.state) &&
        (editor.commands.undoInputRule() ||
          backspaceToFoldedHeading(editor.state, editor.view.dispatch))
    }
  },

  addProseMirrorPlugins() {
    return [...(this.parent?.() ?? []), createCollapsibleHeadingPlugin()]
  }
})

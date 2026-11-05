// A deck is Markdown whose slides are separated by `---` lines (horizontal
// rules). In the editor, slides are the runs of top-level nodes between
// horizontalRule nodes. Slide operations are transactions, so ⌘Z undoes them.

import type { Editor } from '@tiptap/core'
import { Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'

const SEPARATOR = 'horizontalRule'

/** Splits a deck body on `---` lines outside fenced code. */
export function splitSlides(body: string): string[] {
  const slides: string[] = []
  let current: string[] = []
  let fence: string | null = null
  for (const line of body.split(/\r?\n/)) {
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (marker && (!fence || marker.startsWith(fence))) fence = fence ? null : marker
    if (!fence && /^\s{0,3}(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      slides.push(current.join('\n'))
      current = []
      continue
    }
    current.push(line)
  }
  slides.push(current.join('\n'))
  return slides.map((slide) => slide.trim())
}

export interface SlideRange {
  /** Position of the slide's first node (or where it would go when empty). */
  from: number
  /** Position after its last node. */
  to: number
}

/** Ranges of every slide in the document, separators excluded. */
export function slideRanges(doc: ProseMirrorNode): SlideRange[] {
  const ranges: SlideRange[] = []
  let from = 0
  doc.forEach((node, offset) => {
    if (node.type.name !== SEPARATOR) return
    ranges.push({ from, to: offset })
    from = offset + node.nodeSize
  })
  ranges.push({ from, to: doc.content.size })
  return ranges
}

/** Index of the slide holding `pos`. */
export function slideAt(doc: ProseMirrorNode, pos: number): number {
  const ranges = slideRanges(doc)
  const index = ranges.findIndex((range) => pos <= range.to)
  return index < 0 ? ranges.length - 1 : index
}

function separator(editor: Editor): ProseMirrorNode {
  return editor.schema.nodes[SEPARATOR].create()
}

function emptyHeading(editor: Editor): ProseMirrorNode {
  const { heading, paragraph } = editor.schema.nodes
  return heading ? heading.create({ level: 2 }) : paragraph.create()
}

function slideContent(doc: ProseMirrorNode, range: SlideRange): Fragment {
  return doc.slice(range.from, range.to).content
}

function focusAt(editor: Editor, pos: number): void {
  const { state } = editor
  const tr = state.tr.setSelection(
    TextSelection.near(state.doc.resolve(Math.min(pos, state.doc.content.size)))
  )
  editor.view.dispatch(tr.scrollIntoView())
  editor.view.focus()
}

/** Current slide index (where the cursor is). */
export function currentSlide(editor: Editor): number {
  return slideAt(editor.state.doc, editor.state.selection.from)
}

/** Adds an empty slide after `index` and puts the cursor in its heading. */
export function addSlide(editor: Editor, index = currentSlide(editor)): void {
  const ranges = slideRanges(editor.state.doc)
  const at = ranges[Math.min(index, ranges.length - 1)].to
  const tr = editor.state.tr.insert(at, Fragment.from([separator(editor), emptyHeading(editor)]))
  editor.view.dispatch(tr)
  focusAt(editor, at + 2)
}

export function duplicateSlide(editor: Editor, index = currentSlide(editor)): void {
  const ranges = slideRanges(editor.state.doc)
  const range = ranges[index]
  if (!range) return
  const copy = slideContent(editor.state.doc, range)
  const tr = editor.state.tr.insert(range.to, Fragment.from(separator(editor)).append(copy))
  editor.view.dispatch(tr)
  focusAt(editor, range.to + 2)
}

export function deleteSlide(editor: Editor, index = currentSlide(editor)): void {
  const { doc } = editor.state
  const ranges = slideRanges(doc)
  const range = ranges[index]
  if (!range) return
  let tr = editor.state.tr
  if (ranges.length === 1) {
    tr = tr.replaceWith(0, doc.content.size, editor.schema.nodes.paragraph.create())
  } else if (index > 0) {
    // Take the separator before it along.
    tr = tr.delete(ranges[index - 1].to, range.to)
  } else {
    tr = tr.delete(range.from, ranges[1].from)
  }
  editor.view.dispatch(tr)
  const after = slideRanges(editor.state.doc)
  focusAt(editor, after[Math.min(index, after.length - 1)].from + 1)
}

/** Moves a slide one place up (-1) or down (+1). */
export function moveSlide(editor: Editor, direction: -1 | 1, index = currentSlide(editor)): void {
  const { doc } = editor.state
  const ranges = slideRanges(doc)
  const other = index + direction
  if (!ranges[index] || !ranges[other]) return
  const [first, second] = direction < 0 ? [other, index] : [index, other]
  const a = ranges[first]
  const b = ranges[second]
  const swapped = slideContent(doc, b)
    .append(Fragment.from(separator(editor)))
    .append(slideContent(doc, a))
  editor.view.dispatch(editor.state.tr.replaceWith(a.from, b.to, swapped))
  const after = slideRanges(editor.state.doc)
  focusAt(editor, after[other].from + 1)
}

/** Moves the cursor to the start of a slide and scrolls it into view. */
export function goToSlide(editor: Editor, index: number): void {
  const range = slideRanges(editor.state.doc)[index]
  if (range) focusAt(editor, range.from + 1)
}

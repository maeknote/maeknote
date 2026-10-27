import { TextSelection, type Transaction } from '@tiptap/pm/state'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { Editor as TiptapEditor } from '@tiptap/react'
import { useCallback, useEffect, useRef, useState, type ReactElement, type RefObject } from 'react'
import { HEADING_TOGGLE_PLUGIN_KEY } from '../extensions/heading'

interface HeadingRailProps {
  editor: TiptapEditor
  scrollContainerRef: RefObject<HTMLDivElement | null>
}

type HeadingLevel = 1 | 2 | 3

/** Document-derived rail entry. Changes only when the document changes. */
interface HeadingRailItem {
  id: string
  level: HeadingLevel
  pos: number
  text: string
}

const ACTIVE_SCROLL_OFFSET_PX = 56
const NO_HEADINGS: HeadingRailItem[] = []

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function getElementFromDomNode(domNode: globalThis.Node | null): HTMLElement | null {
  if (domNode instanceof HTMLElement) return domNode
  if (domNode instanceof Text) return domNode.parentElement
  return null
}

function getFallbackScrollRatio(pos: number, docSize: number): number {
  if (docSize <= 0) return 0
  return clamp(pos / docSize, 0, 1)
}

function getHeadingTargetScrollTop(
  editor: TiptapEditor,
  scrollContainer: HTMLDivElement,
  containerTop: number,
  maxScrollTop: number,
  pos: number,
  docSize: number
): number {
  if (maxScrollTop <= 0) return 0

  const headingElement = getElementFromDomNode(editor.view.nodeDOM(pos))
  if (!headingElement) {
    return getFallbackScrollRatio(pos, docSize) * maxScrollTop
  }

  const headingTop = headingElement.getBoundingClientRect().top
  return clamp(headingTop - containerTop + scrollContainer.scrollTop, 0, maxScrollTop)
}

function collectHeadingRailItems(doc: ProseMirrorNode): HeadingRailItem[] {
  const headings: HeadingRailItem[] = []

  doc.descendants((node, pos) => {
    if (node.type.name !== 'heading') return

    const level = Number(node.attrs.level)
    if (level !== 1 && level !== 2 && level !== 3) return

    const text = node.textContent.trim() || `Untitled heading`
    headings.push({ id: `${pos}-${level}-${text}`, level, pos, text })
  })

  return headings
}

function sameHeadings(a: HeadingRailItem[], b: HeadingRailItem[]): boolean {
  return a.length === b.length && a.every((item, index) => item.id === b[index].id)
}

/** Scroll offsets of each heading, measured from the current layout. */
function measureHeadingOffsets(
  editor: TiptapEditor,
  scrollContainer: HTMLDivElement,
  headings: HeadingRailItem[]
): number[] {
  if (headings.length === 0) return []
  const containerTop = scrollContainer.getBoundingClientRect().top
  const maxScrollTop = Math.max(scrollContainer.scrollHeight - scrollContainer.clientHeight, 0)
  const docSize = editor.state.doc.content.size
  return headings.map((heading) =>
    getHeadingTargetScrollTop(
      editor,
      scrollContainer,
      containerTop,
      maxScrollTop,
      heading.pos,
      docSize
    )
  )
}

function getActiveHeadingPos(
  headings: HeadingRailItem[],
  offsets: number[],
  scrollContainer: HTMLDivElement | null
): number | null {
  if (headings.length === 0 || !scrollContainer) return null

  const currentScrollTop = scrollContainer.scrollTop + ACTIVE_SCROLL_OFFSET_PX
  let activePos = headings[0].pos

  for (let index = 0; index < headings.length; index += 1) {
    if ((offsets[index] ?? 0) > currentScrollTop) break
    activePos = headings[index].pos
  }

  return activePos
}

export function HeadingRail({ editor, scrollContainerRef }: HeadingRailProps): ReactElement | null {
  const [headings, setHeadings] = useState<HeadingRailItem[]>(NO_HEADINGS)
  const [activeHeadingPos, setActiveHeadingPos] = useState<number | null>(null)
  const headingsRef = useRef<HeadingRailItem[]>(NO_HEADINGS)
  const offsetsRef = useRef<number[]>([])

  const refreshActiveHeading = useCallback((): void => {
    setActiveHeadingPos(
      getActiveHeadingPos(headingsRef.current, offsetsRef.current, scrollContainerRef.current)
    )
  }, [scrollContainerRef])

  useEffect(() => {
    const scrollContainer = scrollContainerRef.current
    if (!scrollContainer || editor.isDestroyed) return

    let frameId: number | null = null
    let needsList = true

    const refresh = (): void => {
      frameId = null
      if (editor.isDestroyed) return
      if (needsList) {
        needsList = false
        const next = collectHeadingRailItems(editor.state.doc)
        if (!sameHeadings(headingsRef.current, next)) {
          headingsRef.current = next.length === 0 ? NO_HEADINGS : next
          setHeadings(headingsRef.current)
        }
      }
      offsetsRef.current = measureHeadingOffsets(editor, scrollContainer, headingsRef.current)
      refreshActiveHeading()
    }

    const schedule = (): void => {
      if (frameId === null) frameId = requestAnimationFrame(refresh)
    }

    // Document edits change the list and positions; heading folds change only
    // the layout. Selection-only transactions need no work here: the active
    // heading follows the scroll position.
    const handleTransaction = ({ transaction }: { transaction: Transaction }): void => {
      if (transaction.docChanged) {
        needsList = true
        schedule()
      } else if (transaction.getMeta(HEADING_TOGGLE_PLUGIN_KEY)) {
        schedule()
      }
    }

    editor.on('transaction', handleTransaction)
    scrollContainer.addEventListener('scroll', refreshActiveHeading, { passive: true })

    // Size changes (window, sidebar, split, folds) move headings. Offsets are
    // stored in a ref, so a resize re-renders only if the active heading moves.
    const resizeObserver = new ResizeObserver(schedule)
    resizeObserver.observe(scrollContainer)
    resizeObserver.observe(editor.view.dom)

    schedule()

    return () => {
      editor.off('transaction', handleTransaction)
      scrollContainer.removeEventListener('scroll', refreshActiveHeading)
      resizeObserver.disconnect()
      if (frameId !== null) {
        cancelAnimationFrame(frameId)
      }
    }
  }, [editor, refreshActiveHeading, scrollContainerRef])

  const jumpToHeading = useCallback(
    (pos: number): void => {
      if (editor.isDestroyed) return

      const targetPos = clamp(pos + 1, 1, editor.state.doc.content.size)
      const selection = TextSelection.near(editor.state.doc.resolve(targetPos), 1)
      const transaction = editor.state.tr.setSelection(selection)
      editor.view.dispatch(transaction)
      editor.view.dom.focus({ preventScroll: true })

      const scrollContainer = scrollContainerRef.current
      if (!scrollContainer) return

      const targetScrollTop = getHeadingTargetScrollTop(
        editor,
        scrollContainer,
        scrollContainer.getBoundingClientRect().top,
        Math.max(scrollContainer.scrollHeight - scrollContainer.clientHeight, 0),
        pos,
        editor.state.doc.content.size
      )

      requestAnimationFrame(() => {
        scrollContainer.scrollTo({ top: targetScrollTop })
        setActiveHeadingPos(pos)
      })
    },
    [editor, scrollContainerRef]
  )

  if (headings.length === 0) {
    return null
  }

  return (
    <nav className="maek-heading-rail" aria-label="Document headings">
      <div className="maek-heading-rail-stack">
        {headings.map((heading) => {
          return (
            <button
              key={heading.id}
              type="button"
              className="maek-heading-rail-marker"
              data-active={activeHeadingPos === heading.pos ? 'true' : 'false'}
              data-heading-level={heading.level}
              data-no-tooltip
              aria-current={activeHeadingPos === heading.pos ? 'location' : undefined}
              aria-label={`Jump to heading: ${heading.text}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => jumpToHeading(heading.pos)}
            >
              <span className="maek-heading-rail-label" aria-hidden>
                {heading.text}
              </span>
              <span className="maek-heading-rail-line" aria-hidden />
            </button>
          )
        })}
      </div>
    </nav>
  )
}

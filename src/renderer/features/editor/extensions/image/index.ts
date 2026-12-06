import type { Editor, NodeViewRenderer, Range } from '@tiptap/core'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { NoteImageBase, NoteInlineImageBase } from './imageSchema'
import type { NoteMediaKind } from '@shared/noteMedia'
import { InlineImageView } from '../../components/image/InlineImageView'
import { ImageView } from '../../components/image/ImageView'

interface PlaceholderAddPayload {
  id: string
  pos: number
  mediaKind: NoteMediaKind
}

interface PlaceholderRemovePayload {
  id: string
}

type PlaceholderMeta =
  | {
      add: PlaceholderAddPayload
      remove?: never
    }
  | {
      add?: never
      remove: PlaceholderRemovePayload
    }

export const noteImagePlaceholderPluginKey = new PluginKey<DecorationSet>('noteImagePlaceholder')

function resolveImageInsertionRange(editor: Editor, anchorPos: number): Range {
  const imageType = editor.schema.nodes.image
  const $pos = editor.state.doc.resolve(anchorPos)

  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const node = $pos.node(depth)
    if (!node.isBlock) continue

    const parent = $pos.node(depth - 1)
    const index = $pos.index(depth)
    const blockFrom = $pos.before(depth)
    const blockTo = $pos.after(depth)

    const canReplaceEmptyBlock =
      node.isTextblock &&
      node.content.size === 0 &&
      parent.canReplaceWith(index, index + 1, imageType)

    if (canReplaceEmptyBlock) {
      return { from: blockFrom, to: blockTo }
    }

    const canInsertAfterBlock = parent.canReplaceWith(index + 1, index + 1, imageType)
    if (canInsertAfterBlock) {
      return { from: blockTo, to: blockTo }
    }
  }

  return { from: anchorPos, to: anchorPos }
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    noteImage: {
      insertImportedImages: (options: {
        anchorId: string
        images: Array<{ src: string; alt?: string; title?: string }>
      }) => ReturnType
    }
  }
}

function createPlaceholderElement(mediaKind: NoteMediaKind): HTMLElement {
  const element = document.createElement('span')
  element.className = 'maek-note-image-placeholder'
  element.textContent = mediaKind === 'video' ? 'Importing video...' : 'Importing image...'
  return element
}

export function addNoteImagePlaceholder(
  editor: Editor,
  {
    id,
    range,
    insertPos,
    mediaKind
  }: { id: string; range?: Range; insertPos?: number | null; mediaKind: NoteMediaKind }
): void {
  let transaction = editor.state.tr
  let targetPos = insertPos ?? editor.state.selection.from

  if (range) {
    transaction = transaction.deleteRange(range.from, range.to)
    targetPos = range.from
  }

  transaction = transaction.setMeta(noteImagePlaceholderPluginKey, {
    add: { id, pos: targetPos, mediaKind }
  } satisfies PlaceholderMeta)

  editor.view.dispatch(transaction)
}

export function removeNoteImagePlaceholder(editor: Editor, id: string): void {
  editor.view.dispatch(
    editor.state.tr.setMeta(noteImagePlaceholderPluginKey, {
      remove: { id }
    } satisfies PlaceholderMeta)
  )
}

export function findNoteImagePlaceholderPos(editor: Editor, id: string): number | null {
  const decorations = noteImagePlaceholderPluginKey.getState(editor.state)
  if (!decorations) return null

  const found = decorations.find(undefined, undefined, (spec) => spec.id === id)
  return found[0]?.from ?? null
}

function createPlaceholderPlugin() {
  return new Plugin({
    key: noteImagePlaceholderPluginKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, set) {
        let nextSet = set.map(tr.mapping, tr.doc)
        const meta = tr.getMeta(noteImagePlaceholderPluginKey) as PlaceholderMeta | undefined
        if (!meta) {
          return nextSet
        }

        if (meta.add) {
          const { id, pos, mediaKind } = meta.add
          const decoration = Decoration.widget(pos, () => createPlaceholderElement(mediaKind), {
            id,
            side: -1
          })
          nextSet = nextSet.add(tr.doc, [decoration])
        }

        if (meta.remove) {
          const decorations = nextSet.find(
            undefined,
            undefined,
            (spec) => spec.id === meta.remove.id
          )
          nextSet = nextSet.remove(decorations)
        }

        return nextSet
      }
    },
    props: {
      decorations(state) {
        return this.getState(state)
      }
    }
  })
}

export const MaekImage = NoteImageBase.extend({
  addNodeView() {
    return protectVideoControls(ReactNodeViewRenderer(ImageView))
  },

  addProseMirrorPlugins() {
    return [...(this.parent?.() ?? []), createPlaceholderPlugin()]
  },

  addCommands() {
    return {
      ...this.parent?.(),
      insertImportedImages:
        ({ anchorId, images }) =>
        ({ editor, commands }) => {
          const anchorPos = findNoteImagePlaceholderPos(editor, anchorId)
          if (anchorPos == null) {
            return false
          }

          const insertionRange = resolveImageInsertionRange(editor, anchorPos)
          const content = [
            ...images.map((image) => ({
              type: 'image',
              attrs: {
                src: image.src,
                alt: image.alt ?? '',
                title: image.title ?? null
              }
            })),
            { type: 'paragraph' }
          ]

          return commands.insertContentAt(insertionRange, content)
        }
    }
  }
})

/**
 * Native video controls own their pointer and key events. Dragging the
 * timeline or volume slider also starts a native drag of the draggable node
 * DOM, and the press itself never reaches the page. A drag that starts over a
 * video is cancelled here and kept from ProseMirror, which would otherwise
 * record a node drag that never ends and apply it to the next drop.
 */
export function protectVideoControls(render: NodeViewRenderer): NodeViewRenderer {
  return (props) => {
    const view = render(props)
    const stopEvent = view.stopEvent?.bind(view)
    view.stopEvent = (event) => {
      if (event.type === 'dragstart' && isOverVideo(view.dom, event)) {
        event.preventDefault()
        return true
      }
      return (
        (event.target instanceof Element && event.target.closest('video') !== null) ||
        (stopEvent?.(event) ?? false)
      )
    }
    return view
  }
}

function isOverVideo(dom: Node | undefined, event: Event): boolean {
  // Before the editor content mounts, the React renderer returns an empty view.
  if (!(dom instanceof Element) || !(event instanceof MouseEvent)) return false
  return [...dom.querySelectorAll('video')].some((video) => {
    const box = video.getBoundingClientRect()
    return (
      event.clientX >= box.left &&
      event.clientX <= box.right &&
      event.clientY >= box.top &&
      event.clientY <= box.bottom
    )
  })
}

function mediaRowPlugin() {
  const decorate = (doc: Parameters<typeof DecorationSet.create>[0]): DecorationSet => {
    const rows: Decoration[] = []
    doc.descendants((node, pos) => {
      if (node.type.name !== 'paragraph' || node.childCount < 2) return
      let media = 0
      let other = false
      node.forEach((child) => {
        if (child.type.name === 'inlineImage' && child.marks.length === 0) media++
        else if (!child.isText || child.text?.trim()) other = true
      })
      if (!other && media > 1) {
        rows.push(Decoration.node(pos, pos + node.nodeSize, { class: 'maek-media-row' }))
      }
      return false
    })
    return DecorationSet.create(doc, rows)
  }
  return new Plugin<DecorationSet>({
    state: {
      init: (_, state) => decorate(state.doc),
      apply: (tr, before) => (tr.docChanged ? decorate(tr.doc) : before)
    },
    props: {
      decorations(state) {
        return this.getState(state)
      }
    }
  })
}

export const MaekInlineImage = NoteInlineImageBase.extend({
  addNodeView() {
    return protectVideoControls(ReactNodeViewRenderer(InlineImageView, { as: 'span' }))
  },

  addProseMirrorPlugins() {
    return [mediaRowPlugin()]
  }
})

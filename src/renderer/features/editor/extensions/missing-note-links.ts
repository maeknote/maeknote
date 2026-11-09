import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

/**
 * Marks note links whose target file is gone. Decorations only: the document,
 * saved Markdown and undo history are never touched. `useMissingNoteLinks`
 * decides which ranges are missing and sends them as plugin meta.
 */

export interface MissingNoteLinksMeta {
  ranges: Array<{ from: number; to: number }>
}

export const missingNoteLinksKey = new PluginKey<DecorationSet>('maekMissingNoteLinks')

export const MISSING_NOTE_LINK_CLASS = 'maek-note-link-missing'

export const MissingNoteLinks = Extension.create({
  name: 'missingNoteLinks',

  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: missingNoteLinksKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, decorations) {
            const meta = tr.getMeta(missingNoteLinksKey) as MissingNoteLinksMeta | undefined
            if (meta) {
              return DecorationSet.create(
                tr.doc,
                meta.ranges.map((range) =>
                  Decoration.inline(range.from, range.to, { class: MISSING_NOTE_LINK_CLASS })
                )
              )
            }
            return tr.docChanged ? decorations.map(tr.mapping, tr.doc) : decorations
          }
        },
        props: {
          decorations: (state) => missingNoteLinksKey.getState(state)
        }
      })
    ]
  }
})

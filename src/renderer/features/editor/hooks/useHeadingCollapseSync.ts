import { useEffect, useRef } from 'react'
import type { Editor as TiptapEditor } from '@tiptap/react'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { useHeadingCollapseStore } from '../stores/headingCollapseStore'
import { buildFoldKeys, resolveKeysToFolds } from '../extensions/heading/headingKeys'
import { HEADING_TOGGLE_PLUGIN_KEY, type HeadingFold } from '../extensions/heading'

export function useHeadingCollapseSync(editor: TiptapEditor | null, tabId: string): void {
  const restoredRef = useRef(false)
  const prevFoldsRef = useRef<HeadingFold[] | null>(null)
  const prevDocRef = useRef<ProseMirrorNode | null>(null)
  // Folds can arrive after the editor mounted (workspace state still loading).
  const hydrationVersion = useHeadingCollapseStore((s) => s.hydrationVersion)

  // Restore collapsed state on editor ready
  useEffect(() => {
    if (!editor || editor.isDestroyed) return
    restoredRef.current = false

    const restore = (): void => {
      if (restoredRef.current) return
      restoredRef.current = true

      const keys = useHeadingCollapseStore.getState().getCollapsed(tabId)
      if (keys.length === 0) return
      // Never override folds the user already changed in this editor.
      const current = HEADING_TOGGLE_PLUGIN_KEY.getState(editor.state)?.folds
      if (current && current.length > 0) return

      const folds = resolveKeysToFolds(editor.state.doc, keys)
      if (folds.length === 0) return

      editor.view.dispatch(
        editor.state.tr.setMeta(HEADING_TOGGLE_PLUGIN_KEY, { type: 'restore', folds })
      )
    }

    // Restore after a frame to ensure editor is fully initialized
    const frameId = requestAnimationFrame(restore)
    return () => cancelAnimationFrame(frameId)
  }, [editor, tabId, hydrationVersion])

  // Sync plugin state changes to Zustand store
  useEffect(() => {
    if (!editor || editor.isDestroyed) return

    const handleTransaction = (): void => {
      // Until the persisted folds were applied, the editor's empty state is
      // not a user choice and must not overwrite them.
      if (!restoredRef.current) return
      const folds = HEADING_TOGGLE_PLUGIN_KEY.getState(editor.state)?.folds ?? []
      const doc = editor.state.doc

      // Keys depend on the document too: a line added below a folded heading
      // turns its key into a partial one without moving the fold.
      if (prevFoldsRef.current === folds && (folds.length === 0 || prevDocRef.current === doc)) {
        return
      }
      prevFoldsRef.current = folds
      prevDocRef.current = doc

      useHeadingCollapseStore.getState().setCollapsed(tabId, buildFoldKeys(doc, folds))
    }

    editor.on('transaction', handleTransaction)
    return () => {
      editor.off('transaction', handleTransaction)
    }
  }, [editor, tabId])
}

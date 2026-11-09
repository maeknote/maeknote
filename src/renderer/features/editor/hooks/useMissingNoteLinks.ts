// Keeps the missing-link marks of one editor in step with the disk: rechecks
// every link target after the document changes (typing, reloads after link
// rewriting) and after any file tree change. No cache, so paths the watcher
// does not report (hidden or excluded folders) never keep a stale answer.

import { useEffect } from 'react'
import type { Editor } from '@tiptap/react'
import type { Transaction } from '@tiptap/pm/state'
import { onTreeBatchApplied, useWorkspaceStore } from '@renderer/features/explorer'
import { missingNoteLinksKey, type MissingNoteLinksMeta } from '../extensions/missing-note-links'
import { collectNoteLinks, missingRanges } from '../utils/noteLinkTargets'

const CHECK_DELAY_MS = 300

type Ranges = MissingNoteLinksMeta['ranges']

function sameRanges(a: Ranges, b: Ranges): boolean {
  return (
    a.length === b.length && a.every((range, i) => range.from === b[i].from && range.to === b[i].to)
  )
}

export function useMissingNoteLinks(editor: Editor | null, notePath: string): void {
  const rootPath = useWorkspaceStore((state) => state.rootPath)

  useEffect(() => {
    if (!editor || editor.isDestroyed || !rootPath) return
    let disposed = false
    let timer: ReturnType<typeof setTimeout> | null = null

    // Compares with the decorations as they are now (mapped through edits since).
    const show = (ranges: Ranges): void => {
      const current = (missingNoteLinksKey.getState(editor.state)?.find() ?? []).map(
        ({ from, to }) => ({ from, to })
      )
      if (sameRanges(ranges, current)) return
      const meta: MissingNoteLinksMeta = { ranges }
      editor.view.dispatch(
        editor.state.tr.setMeta(missingNoteLinksKey, meta).setMeta('addToHistory', false)
      )
    }

    const run = async (): Promise<void> => {
      if (disposed || editor.isDestroyed) return
      if (useWorkspaceStore.getState().rootStatus === 'missing') return show([])
      const doc = editor.state.doc
      const links = collectNoteLinks(doc, notePath, rootPath)
      const targets = [...new Set(links.map((link) => link.target))]
      if (!targets.length) return show([])
      let exists: boolean[]
      try {
        exists = await window.api.pathsExist(targets, { match: 'openable' })
      } catch (error) {
        console.warn('[MissingNoteLinks] existence check failed:', error)
        return
      }
      if (disposed || editor.isDestroyed) return
      // The ranges belong to `doc`; a newer document gets its own check.
      if (editor.state.doc !== doc) return schedule()
      // Changing decorations next to text being composed (Korean IME) can break it.
      if (editor.view.composing) return schedule()
      show(missingRanges(links, targets, exists))
    }

    function schedule(): void {
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        void run()
      }, CHECK_DELAY_MS)
    }

    const handleTransaction = ({ transaction }: { transaction: Transaction }): void => {
      if (transaction.docChanged) schedule()
    }
    editor.on('transaction', handleTransaction)
    const unsubscribeTree = onTreeBatchApplied(schedule)
    void run()

    return () => {
      disposed = true
      if (timer !== null) clearTimeout(timer)
      editor.off('transaction', handleTransaction)
      unsubscribeTree()
    }
  }, [editor, notePath, rootPath])
}

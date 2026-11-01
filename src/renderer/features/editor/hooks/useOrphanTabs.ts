// Confirm external deletions against disk; preserve tabs and recover them when files return.
import { useEffect } from 'react'
import { onTreeBatchApplied, useWorkspaceStore } from '@renderer/features/explorer'
import { isPathAtOrUnder } from '@shared/pathKey'
import { useTabStore } from '../stores/tabStore'
import { isEditableMarkdownTab, isTabDirty } from '../utils/frontmatter'
import { toTabOpenPayload } from '../utils/readFileView'
import { hasPendingEdits } from '../services/editBuffers'

export function useOrphanTabs(): void {
  const rootPath = useWorkspaceStore((state) => state.rootPath)
  useEffect(() => {
    if (!rootPath) return
    let disposed = false
    const timers = new Set<ReturnType<typeof setTimeout>>()
    const active = (): boolean =>
      !disposed &&
      useWorkspaceStore.getState().rootPath === rootPath &&
      useWorkspaceStore.getState().rootStatus !== 'missing'
    const check = async (paths: string[], restore: boolean): Promise<void> => {
      if (!active() || !paths.length) return
      const tabs = useTabStore
        .getState()
        .tabs.filter(
          (tab) =>
            (!restore || tab.saveState?.conflict === 'deleted') &&
            paths.some((path) => isPathAtOrUnder(tab.id, path))
        )
      if (!tabs.length) return
      try {
        const exists = await window.api.pathsExist(tabs.map((tab) => tab.id))
        if (!active()) return
        for (const [index, snapshot] of tabs.entries()) {
          const current = useTabStore
            .getState()
            .tabs.find((tab) => tab.sessionId === snapshot.sessionId && tab.id === snapshot.id)
          if (!current) continue
          if (!restore && !exists[index]) {
            useTabStore.getState().setTabSaveState(current.sessionId, {
              status: 'conflict',
              conflict: 'deleted',
              message: 'This file was deleted or moved outside the app.'
            })
          } else if (restore && exists[index] && current.saveState?.conflict === 'deleted') {
            if (
              (isEditableMarkdownTab(current) || current.viewKind === 'blocked') &&
              !isTabDirty(current) &&
              !hasPendingEdits(current.sessionId)
            ) {
              const result = await window.api.readFile(current.id)
              const latest = useTabStore
                .getState()
                .tabs.find((tab) => tab.sessionId === current.sessionId && tab.id === current.id)
              if (!active() || !latest) continue
              if (
                result.success &&
                (result.kind === 'markdown' || result.kind === 'blocked') &&
                !isTabDirty(latest) &&
                !hasPendingEdits(latest.sessionId)
              ) {
                useTabStore.getState().reloadContent(latest.id, toTabOpenPayload(result))
                continue
              }
              if (!result.success) continue
            }
            useTabStore.getState().setTabSaveState(current.sessionId, undefined)
          }
        }
      } catch (error) {
        console.warn('[OrphanTabs] existence check failed:', error)
      }
    }
    const unsubscribe = onTreeBatchApplied(({ changeList }) => {
      if (!active()) return
      const adds = changeList.changes.flatMap((change) =>
        change.op === 'add' && change.node ? [change.node.id] : []
      )
      void check(adds, true)
      if (changeList.origin === 'operation') return
      const deletes = changeList.changes.flatMap((change) =>
        change.op === 'delete' && change.path ? [change.path] : []
      )
      if (!deletes.length) return
      const timer = setTimeout(() => {
        timers.delete(timer)
        void check(deletes, false)
      }, 100)
      timers.add(timer)
    })
    const unsubscribeContent = window.api.onFileContentChanged((path) => {
      void check([path], true)
    })
    return () => {
      disposed = true
      for (const timer of timers) clearTimeout(timer)
      unsubscribe()
      unsubscribeContent()
    }
  }, [rootPath])
}

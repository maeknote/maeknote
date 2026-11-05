// After a rename or move, main rewrites the links that broke (see
// src/main/backlinks/backlinkService.ts). These helpers keep open tabs in step
// with those writes.

import type { LinksUpdated } from '@shared/types'
import { useTabStore } from '../stores/tabStore'
import { getTabSavePath, isEditableMarkdownTab, isTabDirty } from '../utils/frontmatter'
import { toTabOpenPayload } from '../utils/readFileView'
import { hasPendingEdits } from './editBuffers'
import { saveAllTabs } from './tabSaveService'

/**
 * Save open notes before a move, so main can rewrite their links on disk
 * without colliding with unsaved input.
 */
export async function saveNotesBeforeMove(): Promise<void> {
  await saveAllTabs().catch(() => false)
}

/**
 * Reloads clean open tabs whose note main rewrote. Call after the tab paths
 * were rebased: a moved note is rewritten at its new path, which the watcher
 * may report before the tab knows it. Dirty tabs are left to the watcher's
 * conflict banner.
 */
export async function reloadTabsAfterLinkUpdate(update: LinksUpdated | undefined): Promise<void> {
  if (!update?.files.length) return
  for (const filePath of update.files) {
    const tab = useTabStore.getState().tabs.find((t) => getTabSavePath(t) === filePath)
    if (!tab || !isEditableMarkdownTab(tab)) continue
    if (isTabDirty(tab) || hasPendingEdits(tab.sessionId)) continue
    const result = await window.api.readFile(filePath)
    if (!result.success || result.kind !== 'markdown') continue
    const current = useTabStore.getState().tabs.find((t) => t.sessionId === tab.sessionId)
    if (!current || isTabDirty(current) || current.diskBaseline?.hash === result.baseline.hash)
      continue
    useTabStore.getState().reloadContent(current.id, toTabOpenPayload(result))
  }
}

/** Toast text for a link update, or null when nothing changed. */
export function describeLinkUpdate(update: LinksUpdated | undefined): string | null {
  const count = update?.files.length ?? 0
  if (!count) return null
  return `Updated links in ${count} ${count === 1 ? 'note' : 'notes'}`
}

/** Reload rewritten tabs, then report how many notes changed. */
export async function finishLinkUpdate(
  update: LinksUpdated | undefined,
  notify: (message: string) => void
): Promise<void> {
  await reloadTabsAfterLinkUpdate(update)
  const message = describeLinkUpdate(update)
  if (message) notify(message)
}

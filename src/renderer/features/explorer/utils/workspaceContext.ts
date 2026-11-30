import { closeCsv, flushCsv } from '@renderer/features/spreadsheet'
import { useTabStore } from '../../editor/stores/tabStore'
import { saveAllTabs } from '../../editor/services/tabSaveService'
import { isTabSessionOwner } from '../../editor/hooks/tabSessionRole'
import { useWorkspaceStore } from '../stores/workspaceStore'

async function saveCurrentWorkspaceTabsBeforeSwitch(nextRootPath: string): Promise<void> {
  const currentRootPath = useWorkspaceStore.getState().rootPath
  if (!currentRootPath || currentRootPath === nextRootPath) return
  const isOwner = isTabSessionOwner(currentRootPath)
  if (!isOwner) return

  const snapshot = useTabStore.getState().getSessionSnapshot()
  if (snapshot.tabs.length === 0) return

  const result = await window.api.saveTabSession(currentRootPath, { version: 7, ...snapshot })
  if (!result.success && result.error !== 'not tab session owner') {
    console.error('[workspaceContext] Failed to save tab session before switch:', result.error)
  }
}

/**
 * Save every open note before this window leaves its workspace. Returns false
 * when a note could not be saved (conflict or write error); the caller must
 * then stay in the current workspace so the draft and its banner survive.
 */
export async function saveTabsBeforeWorkspaceSwitch(nextRootPath: string): Promise<boolean> {
  const currentRootPath = useWorkspaceStore.getState().rootPath
  if (!currentRootPath || currentRootPath === nextRootPath) return true
  return saveAllTabs()
}

export async function prepareWindowWorkspaceContext(nextRootPath: string): Promise<void> {
  const currentRootPath = useWorkspaceStore.getState().rootPath
  const isWorkspaceSwitch = Boolean(currentRootPath && currentRootPath !== nextRootPath)

  if (isWorkspaceSwitch && !(await flushCsv()))
    throw new Error('Save or resolve CSV drafts before switching workspace.')
  await saveCurrentWorkspaceTabsBeforeSwitch(nextRootPath)
  if (isWorkspaceSwitch) {
    for (const tab of useTabStore.getState().tabs)
      if (!(await closeCsv(tab.id))) throw new Error('Could not close CSV draft.')
    useTabStore.getState().closeAllTabs()
  }
  await window.api.setWindowWorkspaceContext({ workspacePath: nextRootPath })
}

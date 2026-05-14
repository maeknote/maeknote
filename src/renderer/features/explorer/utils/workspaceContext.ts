import { useTabStore } from '../../editor/stores/tabStore'
import { isTabSessionOwner } from '../../editor/hooks/tabSessionRole'
import { useWorkspaceStore } from '../stores/workspaceStore'

async function saveCurrentWorkspaceTabsBeforeSwitch(nextRootPath: string): Promise<void> {
  const currentRootPath = useWorkspaceStore.getState().rootPath
  if (!currentRootPath || currentRootPath === nextRootPath) return
  const isOwner = isTabSessionOwner(currentRootPath)
  if (!isOwner) return

  const snapshot = useTabStore.getState().getSessionSnapshot()
  if (snapshot.tabs.length === 0) return

  const result = await window.api.saveTabSession(currentRootPath, { version: 4, ...snapshot })
  if (!result.success && result.error !== 'not tab session owner') {
    console.error('[workspaceContext] Failed to save tab session before switch:', result.error)
  }
}

export async function prepareWindowWorkspaceContext(nextRootPath: string): Promise<void> {
  const currentRootPath = useWorkspaceStore.getState().rootPath
  const isWorkspaceSwitch = Boolean(currentRootPath && currentRootPath !== nextRootPath)

  await saveCurrentWorkspaceTabsBeforeSwitch(nextRootPath)
  if (isWorkspaceSwitch) {
    useTabStore.getState().closeAllTabs()
  }
  await window.api.setWindowWorkspaceContext({ workspacePath: nextRootPath })
}

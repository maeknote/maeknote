import { useWorkspaceStore } from '@renderer/features/explorer'
import { create } from 'zustand'
import type { CustomPageMountInfo } from '@shared/types'

export const useBrowserPageStore = create<{ pages: CustomPageMountInfo[] }>(() => ({ pages: [] }))
export async function openBrowserPage(path: string): Promise<string | null> {
  const root = useWorkspaceStore.getState().rootPath
  try {
    const result = await window.api.openBrowserPage(path)
    if (!result.success) return result.error
    if (root !== useWorkspaceStore.getState().rootPath) {
      await window.api.stopBrowserPage(result.page.mountId)
      return 'Workspace changed while opening the browser page'
    }
    useBrowserPageStore.setState((state) => ({ pages: [...state.pages, result.page] }))
    return null
  } catch (error) {
    return error instanceof Error ? error.message : 'Failed to open browser page'
  }
}

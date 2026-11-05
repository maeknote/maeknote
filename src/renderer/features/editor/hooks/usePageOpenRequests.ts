import { useEffect } from 'react'
import { useWorkspaceStore } from '@renderer/features/explorer/stores/workspaceStore'

/**
 * HTML pages open workspace files with `page.openNote(path)` (a graph node,
 * a table row). Main relays the request to the window showing the page; it is
 * honored only while this window has focus, i.e. right after a click in it.
 */
export function usePageOpenRequests(): void {
  useEffect(
    () =>
      window.api.onCustomPageOpenFile(({ path, mode }) => {
        if (!document.hasFocus()) return
        const { rootPath, setFileOpenIntent } = useWorkspaceStore.getState()
        if (!rootPath) return
        const segments = path.split('/')
        const fileName = segments[segments.length - 1]
        setFileOpenIntent({
          fileId: `${rootPath}/${path}`,
          fileName,
          parentName: segments.length > 1 ? segments[segments.length - 2] : '',
          mode
        })
      }),
    []
  )
}

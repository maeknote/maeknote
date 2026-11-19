import { Fragment, useMemo, type ReactElement } from 'react'
import { useLayout } from '@renderer/context'
import { useWorkspaceStore } from '../../explorer/stores/workspaceStore'
import type { TabItem } from '../types'

interface BreadcrumbProps {
  tab: TabItem
}

interface FolderCrumb {
  label: string
  path: string
}

/**
 * Parent folders of the tab's file, rendered inline before the file name in the
 * file header. Clicking a folder reveals it in the explorer, opening the
 * sidebar first when it is collapsed.
 */
export function Breadcrumb({ tab }: BreadcrumbProps): ReactElement | null {
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const setFocusNodeId = useWorkspaceStore((s) => s.setFocusNodeId)
  const { isLeftCollapsed, toggleLeft } = useLayout()

  const folders = useMemo((): FolderCrumb[] => {
    if (!rootPath || !tab.id.startsWith(rootPath + '/')) return []
    const parts = tab.id.slice(rootPath.length + 1).split('/')
    const items: FolderCrumb[] = []
    let currentPath = rootPath
    for (let i = 0; i < parts.length - 1; i++) {
      currentPath += '/' + parts[i]
      items.push({ label: parts[i], path: currentPath })
    }
    return items
  }, [tab.id, rootPath])

  if (folders.length === 0) return null

  return (
    <nav aria-label="File location" className="file-header-crumbs">
      {folders.map((folder) => (
        <Fragment key={folder.path}>
          <button
            type="button"
            onClick={() => {
              if (isLeftCollapsed) toggleLeft()
              setFocusNodeId(folder.path)
            }}
            className="file-header-crumb"
            data-hover-hint={`Show ${folder.label} in file tree`}
          >
            {folder.label}
          </button>
          <span className="file-header-crumb-sep" aria-hidden>
            /
          </span>
        </Fragment>
      ))}
    </nav>
  )
}

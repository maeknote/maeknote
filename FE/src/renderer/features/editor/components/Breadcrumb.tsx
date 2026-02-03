import { useMemo, useCallback } from 'react'
import { useWorkspaceStore } from '../../explorer/stores/workspaceStore'
import { getDisplayName } from '../utils/displayName'
import type { TabItem } from '../types'

interface CrumbItem {
  label: string
  path: string | null
  isDir: boolean
}

interface BreadcrumbProps {
  tab: TabItem
}

export function Breadcrumb({ tab }: BreadcrumbProps) {
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const rootName = useWorkspaceStore((s) => s.rootName)
  const setFocusNodeId = useWorkspaceStore((s) => s.setFocusNodeId)

  const crumbs = useMemo((): CrumbItem[] => {
    if (!rootPath || !rootName) return []

    const filePath = tab.id

    // Get relative path from workspace root
    const relative = filePath.startsWith(rootPath + '/')
      ? filePath.slice(rootPath.length + 1)
      : filePath

    const parts = relative.split('/')
    const items: CrumbItem[] = []

    // Intermediate folders (skip root)
    let currentPath = rootPath
    for (let i = 0; i < parts.length - 1; i++) {
      currentPath += '/' + parts[i]
      items.push({ label: parts[i], path: currentPath, isDir: true })
    }

    // File name (last segment)
    const fileName = parts[parts.length - 1]
    items.push({ label: getDisplayName(fileName), path: null, isDir: false })

    return items
  }, [tab.id, rootPath, rootName])

  const handleFolderClick = useCallback(
    (path: string) => {
      setFocusNodeId(path)
    },
    [setFocusNodeId]
  )

  if (crumbs.length === 0) return null

  return (
    <div className="px-8 pt-1 shrink-0">
      <div className="flex items-center text-xs text-muted-text">
        {crumbs.map((crumb, i) => (
          <span key={crumb.path ?? `file-${i}`} className="flex items-center">
            {i > 0 && <span className="mx-1.5">/</span>}
            {crumb.isDir ? (
              <button
                onClick={() => handleFolderClick(crumb.path!)}
                className="hover:text-neutral-ink transition-colors"
              >
                {crumb.label}
              </button>
            ) : (
              <span>{crumb.label}</span>
            )}
          </span>
        ))}
      </div>
    </div>
  )
}

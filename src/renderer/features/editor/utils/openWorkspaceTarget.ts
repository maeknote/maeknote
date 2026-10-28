import { normalizedPathIndex, pathKey } from '@shared/pathKey'
import { dirname, resolvePath } from '@renderer/lib/pathUtils'
import { getSearchableFilesSnapshot } from '../../explorer/stores/workspaceStore'
import { useTabStore } from '../stores/tabStore'
import { resolveTabOpenPayload } from './openFileTab'
import { createDatabaseTabOpenPayload } from './readFileView'
import type { FileNode } from '@shared/types'

function findWorkspaceNode(absPath: string): FileNode | null {
  return normalizedPathIndex(getSearchableFilesSnapshot()).get(pathKey(absPath)) ?? null
}

export function getWorkspaceTargetDisplayName(absPath: string): string {
  const node = findWorkspaceNode(absPath)
  return node?.name ?? absPath.split('/').pop() ?? absPath
}

export function getWorkspaceTargetIsDatabase(absPath: string): boolean {
  return findWorkspaceNode(absPath)?.isDatabase === true
}

export async function openWorkspaceTargetPath(absPath: string): Promise<boolean> {
  const node = findWorkspaceNode(absPath)
  absPath = node?.id ?? absPath
  const fileName = node?.name ?? absPath.split('/').pop() ?? ''
  const parentName = node?.parent ? (node.parent.split('/').pop() ?? '') : ''

  if (node?.isDatabase) {
    useTabStore
      .getState()
      .openTab(absPath, fileName, parentName, createDatabaseTabOpenPayload(), false)
    return true
  }

  const tabPayload = await resolveTabOpenPayload(absPath)
  if (!tabPayload) return false

  useTabStore.getState().openTab(absPath, fileName, parentName, tabPayload, false)
  return true
}

export async function openWorkspaceTargetHref(sourcePath: string, href: string): Promise<boolean> {
  const absPath = resolvePath(dirname(sourcePath), href)
  return openWorkspaceTargetPath(absPath)
}

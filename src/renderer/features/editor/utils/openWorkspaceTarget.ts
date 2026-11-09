import { normalizedPathIndex, pathKey } from '@shared/pathKey'
import { dirname, resolvePath } from '@renderer/lib/pathUtils'
import { getSearchableFilesSnapshot } from '../../explorer/stores/workspaceStore'
import { useTabStore } from '../stores/tabStore'
import { resolveTabOpenPayload } from './openFileTab'
import { createDatabaseTabOpenPayload } from './readFileView'
import type { FileNode } from '@shared/types'
import { hasUrlScheme } from '@shared/workspaceLinks'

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

/**
 * Why a note link did not open, as a toast message, or null when nothing should
 * be said (`scheme:` links such as `obsidian:` are not files).
 */
async function describeUnopenedLink(sourcePath: string, href: string): Promise<string | null> {
  if (hasUrlScheme(href)) return null
  const absPath = resolvePath(dirname(sourcePath), href)
  const [exists] = await window.api.pathsExist([absPath], { match: 'openable' }).catch(() => [true])
  return exists ? "Couldn't open this link" : 'Note not found'
}

/** Opens a note link; on failure, passes the reason to `report`. */
export async function openWorkspaceLink(
  sourcePath: string,
  href: string,
  report: (message: string) => void
): Promise<boolean> {
  if (await openWorkspaceTargetHref(sourcePath, href)) return true
  const message = await describeUnopenedLink(sourcePath, href)
  if (message) report(message)
  return false
}

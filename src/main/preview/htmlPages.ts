// The running HTML page host, connected to windows, backlinks and saved permissions.
// Pages run on per-page origins under maek-preview://p-<hash>/_pages/…
// See docs/design-docs/html-page-runtime.md.

import { app } from 'electron'
import { realpath } from 'fs/promises'
import { dirname, resolve } from 'path'
import { IPC_CHANNELS } from '../../shared/constants'
import { getWorkspaceLinkGraph, getWorkspaceNoteLinks } from '../backlinks/backlinkService'
import { isPathWithinWorkspace } from '../fs/workspacePathsExist'
import { sendToWindow } from '../windows/windowState'
import { withPreviewActivity } from './customPages/activity'
import { BrowserPageServers } from './customPages/browserServer'
import { PageError } from './customPages/errors'
import { CustomPageGrants } from './customPages/grants'
import { CustomPageHost } from './customPages/host'
import { getMimeTypeFromPath } from './mimeTypes'
import { injectHtmlPreviewNavigationBridge } from './navigationBridge'

function htmlPreviewCspHeader(): string {
  return [
    "default-src 'self' data: blob:",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' data: blob:",
    "style-src 'self' 'unsafe-inline' data: blob:",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    "frame-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'"
  ].join('; ')
}

export const customPageHost = new CustomPageHost({
  grants: new CustomPageGrants(app.getPath('userData')),
  notifyPermission: (ownerId, event) =>
    sendToWindow(ownerId, IPC_CHANNELS.CUSTOM_PAGE_PERMISSION, event),
  notifyGrant: (ownerId, event) => sendToWindow(ownerId, IPC_CHANNELS.CUSTOM_PAGE_GRANT, event),
  getMimeType: getMimeTypeFromPath,
  assetHeaders: () => ({ 'content-security-policy': htmlPreviewCspHeader() }),
  // Activity prelude first (in <head>, before page scripts), bridge at </body>.
  transformHtml: (html) => injectHtmlPreviewNavigationBridge(withPreviewActivity(html)),
  links: {
    noteLinks: (root, path) => getWorkspaceNoteLinks(root, path),
    graph: (root, query) => getWorkspaceLinkGraph(root, query)
  },
  openNote: (ownerId, _root, path, mode) =>
    sendToWindow(ownerId, IPC_CHANNELS.CUSTOM_PAGE_OPEN_FILE, { path, mode })
})

export const browserPages = new BrowserPageServers(customPageHost)

export function customPageErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof PageError || error instanceof Error) return error.message
  return fallback
}

export async function isRealPathWithinWorkspace(
  workspacePath: string,
  targetPath: string
): Promise<boolean> {
  const [workspaceRealPath, targetRealPath] = await Promise.all([
    realpath(workspacePath),
    realpath(targetPath)
  ])
  return isPathWithinWorkspace(workspaceRealPath, targetRealPath)
}

export async function resolveHtmlPreviewRoot(
  workspacePath: string | null | undefined,
  filePath: string
): Promise<string> {
  const normalizedFilePath = resolve(filePath)
  if (workspacePath) {
    const normalizedWorkspacePath = resolve(workspacePath)
    if (
      isPathWithinWorkspace(normalizedWorkspacePath, normalizedFilePath) &&
      (await isRealPathWithinWorkspace(normalizedWorkspacePath, normalizedFilePath))
    ) {
      return normalizedWorkspacePath
    }
  }

  return dirname(normalizedFilePath)
}

import { onDatabaseSyncProgress } from './maek/databaseSync'
import { SelfWriteTracker } from './fs/selfWriteTracker'
import { DeleteSnapshotStore, fileFingerprint } from './fs/deleteSnapshot'
import { createExactCaseProbe } from './fs/exactPath'
import { isPathWithinWorkspace, workspacePathsExist } from './fs/workspacePathsExist'
import { workspaceStatBatch } from './fs/workspaceStatBatch'
import { copyIntoDirectory } from './fs/copyIntoDirectory'
import { registerCsvHandlers } from './maek/csvFiles'
import { ExternalLinks, isExternalAppUrl } from './externalLinks'
import {
  app,
  shell,
  BrowserWindow,
  ipcMain as rawIpcMain,
  dialog,
  clipboard,
  nativeTheme,
  Menu,
  protocol,
  session,
  webContents
} from 'electron'
import type { MenuItemConstructorOptions, MessageBoxOptions, OpenDialogOptions } from 'electron'
import { join, basename, dirname, extname, relative, resolve, sep } from 'path'
import { existsSync, statSync, lstatSync } from 'fs'
import { rename, writeFile, mkdir, stat, realpath, rm } from 'fs/promises'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import ElectronStore from 'electron-store'
import icon from '../../resources/icon.png?asset'
import { IPC_CHANNELS, MEDIA_PROTOCOL } from '../shared/constants'
import { DEFAULT_PERSISTED_UPDATE_STATE } from '../shared/types'
import { readDocumentFile } from './fs/readDocumentFile'
import { logDiagnostic } from './diagnostics/diagnosticsLog'
import { xlsxPreviewSupervisor } from './preview/xlsx/supervisor'
import type { XlsxPreviewRequest } from '../shared/xlsxPreview'
import {
  listHiddenEntries,
  reconcileDirectories,
  rescanDirectoryShallow,
  scanDirectoryAsync
} from './fs/fileSystem'
import { readExplorerSettings, writeExplorerSettings } from './fs/explorerSettings'
import { UtilityProcessWatchService } from './fs/watchService'
import { validateMove } from './fs/moveValidation'
import { toSafeWriteError, writeFileSafely } from './fs/safeWrite'
import type {
  CollapsedHeadingsPatch,
  EditorStateData,
  RecentFileOp
} from '../shared/workspaceMetadata'
import type {
  OpenDirectoryResult,
  FileNode,
  PickDirectoryRequest,
  PickDirectoryResult,
  LastWorkspaceResult,
  WindowLaunchContext,
  GetWindowLaunchContextResult,
  SetWindowWorkspaceContextRequest,
  SetPinchZoomEnabledRequest,
  OpenWorkspaceInNewWindowRequest,
  OpenPathInNewWindowRequest,
  OpenInNewWindowResult,
  OpenExternalUrlRequest,
  OpenExternalUrlResult,
  OpenWorkspacePathRequest,
  OpenWorkspacePathResult,
  WorkspaceScanProgressEvent,
  ScanFolderRequest,
  ScanFolderResult,
  GetExplorerSettingsResult,
  ListHiddenEntriesResult,
  SetExplorerSettingsRequest,
  SetExplorerSettingsResult,
  StopWatchingRequest,
  GetWorkspaceBootstrapStateResult,
  CreateInitialWorkspaceRequest,
  CreateInitialWorkspaceResult,
  FileChangeList,
  FileChange,
  WatchScope,
  RescanDirectoryRequest,
  RescanDirectoryResult,
  RescanWorkspaceResult,
  ReconcileDirectoriesRequest,
  ReconcileDirectoriesResult,
  PathsExistOptions,
  FileDiskStat,
  WatchStatusEvent,
  MoveFileRequest,
  MoveFileResult,
  ReadFileRequest,
  ReadFileResult,
  GetFileViewKindRequest,
  GetFileViewKindResult,
  ReadPreviewSourceRequest,
  ReadPreviewSourceResult,
  OpenMediaStreamResult,
  OpenFileInDefaultAppRequest,
  OpenFileInDefaultAppResult,
  WriteFileRequest,
  WriteFileResult,
  DeleteFileRequest,
  DeleteFileResult,
  CopyFileRequest,
  CopyFileResult,
  ImportFileRequest,
  ImportFileResult,
  ReadClipboardFilePathsResult,
  CreateFileRequest,
  CreateFileResult,
  CreateFolderRequest,
  CreateFolderResult,
  OpenEditorImageDialogRequest,
  OpenEditorImageDialogResult,
  ReadEditorClipboardSourcesResult,
  ImportNoteImagesRequest,
  ImportNoteImagesResult,
  AppSettingsData,
  GetAppSettingsResult,
  SetAppSettingsResult,
  GetWorkspaceFoldersResult,
  AddWorkspaceFolderRequest,
  AddWorkspaceFolderResult,
  RemoveWorkspaceFolderRequest,
  RemoveWorkspaceFolderResult,
  MaekWorkspace,
  MaekInitRequest,
  MaekInitResult,
  GetWorkspacesResult,
  RegisterWorkspaceRequest,
  RegisterWorkspaceResult,
  UnregisterWorkspaceRequest,
  UnregisterWorkspaceResult,
  TabSession,
  SaveTabSessionResult,
  LoadTabSessionResult,
  TabSessionRole,
  GetTabSessionRoleRequest,
  GetTabSessionRoleResult,
  TabSessionRoleChangedPayload,
  RecentFilesData,
  ApplyRecentFilesResult,
  SaveRecentFilesResult,
  LoadRecentFilesResult,
  FolderAppearanceData,
  SaveFolderAppearanceResult,
  LoadFolderAppearanceResult,
  FavoritesData,
  SaveFavoritesResult,
  LoadFavoritesResult,
  CheckForUpdatesResult,
  PersistedUpdateState,
  GetUpdateStateResult,
  SetUpdateStateRequest,
  SetUpdateStateResult,
  UpdateStateChangedPayload,
  InstallUpdateNowResult,
  GetOnboardingSeenResult,
  SetOnboardingSeenResult,
  DiagnosticsRecordRequest,
  CustomPageMountInfo,
  OpenBrowserPageRequest,
  StopBrowserPageRequest,
  RevealFileRequest,
  CustomPageStateResult,
  CustomPageDecideRequest,
  CustomPageSetGrantRequest,
  CustomPageActionResult
} from '../shared/types'
import {
  initMaek,
  saveTabSession,
  loadTabSession,
  saveRecentFiles,
  loadRecentFiles,
  applyRecentFilesOps,
  loadEditorState,
  patchEditorState,
  saveFolderAppearance,
  loadFolderAppearance,
  saveFavorites,
  loadFavorites
} from './maek/maekManager'
import { seedOnboardingGuide } from './onboarding/guideSeeder'
import { registerDatabaseHandlers } from './maek/databaseHandlers'
import { registerAgentSkillHandlers } from './agentSkills/ipc'
import { closeAllDatabaseDbs, getDatabaseDb, updateDatabaseFolderPrefix } from './maek/databaseDb'
import { handleDatabaseFileEvent } from './maek/databaseSync'
import { registerBacklinkHandlers } from './backlinks/backlinkHandlers'
import {
  handleBacklinkFileEvent,
  handleBacklinkFolderEvent,
  getWorkspaceLinkGraph,
  getWorkspaceNoteLinks,
  reconcileWorkspaceBacklinks,
  updateWorkspaceLinksAfterMove
} from './backlinks/backlinkService'
import { initAutoUpdater, checkForUpdates, installUpdateNow } from './updater'
import { authorizeMediaPath, describeMediaOpenError, MediaStreams } from './preview/mediaStreams'
import {
  NOTE_IMAGE_EXTENSIONS,
  NOTE_VIDEO_EXTENSIONS,
  NOTE_MEDIA_MIME,
  noteMediaKind
} from '../shared/noteMedia'
import { importNoteImages } from './fs/noteImageImport'
import { getPreviewFormatFromPath, resolvePreviewSource } from './preview/previewResolver'
import { BrowserPageServers } from './preview/customPages/browserServer'
import { CustomPageHost } from './preview/customPages/host'
import { CustomPageGrants } from './preview/customPages/grants'
import { PageError } from './preview/customPages/errors'
import { withPreviewActivity } from './preview/customPages/activity'
import { APP_UI_SCHEME, APP_UI_URL, isAppDocument } from '../shared/appDocument'
import { appUiResponse } from './security/appUiProtocol'
import { FileAuthority } from './security/fileAuthority'
import {
  configureProtectedPaths,
  assertPublicPath,
  pathContains,
  canonicalPath
} from './security/paths'
import { IpcSecurity, revalidateRequest } from './security/ipc'
import { IpcFilePolicy } from './security/ipcPolicy'
import { migrateLegacyCsvViews, isLegacyUiFile } from './security/legacyCsvViews'

const deleteSnapshots = new DeleteSnapshotStore()
const mediaStreams = new MediaStreams()

const HTML_PREVIEW_PROTOCOL = 'maek-preview'
const appDocumentUrl =
  is.dev && process.env['ELECTRON_RENDERER_URL'] ? process.env['ELECTRON_RENDERER_URL'] : APP_UI_URL
let fileAuthority: FileAuthority
let filePolicy: IpcFilePolicy
let legacyCsvViews: Record<string, string> = {}
const ipcSecurity = new IpcSecurity(
  appDocumentUrl,
  (owner, closed) => {
    deleteSnapshots.clear(owner)
    mediaStreams.closeOwner(owner)
    xlsxPreviewSupervisor.disposeOwner(owner)
    customPageHost.unmountOwner(owner)
    browserPages.closeOwner(owner)
    stopWatcherForWindow(owner)
    if (closed) fileAuthority.closeWindow(owner)
    else fileAuthority.registerWindow(owner, null)
  },
  (owner) => fileAuthority.generation(owner)
)
const ipcMain = ipcSecurity.registrar(
  rawIpcMain,
  (event, channel, args) => filePolicy.authorize(event, channel, args),
  (event, channel) => filePolicy.sync(event, channel),
  (event, channel, args) => filePolicy.mutation(event, channel, args)
)

if (is.dev) {
  app.commandLine.appendSwitch('disable-gpu-sandbox')
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: MEDIA_PROTOCOL,
    privileges: { standard: true, secure: true, stream: true }
  },
  {
    scheme: APP_UI_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
  },
  {
    scheme: HTML_PREVIEW_PROTOCOL,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
])

// Default app settings
// Body text defaults for new installs (16px / 1.6). Installs created before this
// default changed keep 14px / 1.5 via LEGACY_EDITOR_DEFAULTS (see store init).
const DEFAULT_APP_SETTINGS: AppSettingsData = {
  theme: 'system',
  keyColor: 'red',
  confirmExternalLinks: true,
  editor: {
    fontFamily: 'Inter',
    fontSize: 16,
    lineSpacing: 1.6
  },
  layout: {
    isLeftCollapsed: false,
    leftWidth: 300
  }
}

const LEGACY_EDITOR_DEFAULTS: AppSettingsData['editor'] = {
  fontFamily: 'Inter',
  fontSize: 14,
  lineSpacing: 1.5
}

// Store schema for session persistence
interface StoreSchema {
  lastWorkspacePath: string | null
  hasCompletedInitialWorkspaceSetup: boolean
  appSettings: AppSettingsData
  workspaceFolders: string[] // Legacy, will be migrated
  maekWorkspaces: MaekWorkspace[]
  updateState: PersistedUpdateState
  hasSeenOnboarding: boolean
}

// Store instance - initialized in app.whenReady() to ensure Electron context is available
let store: InstanceType<typeof ElectronStore<StoreSchema>>

// Window-scoped runtime state for multi-window behavior.
const workspaceScanMetrics = new Map<string, { fileCount: number; directoryCount: number }>()
const watchService = new UtilityProcessWatchService((rootPath) => ({
  fileCount: workspaceScanMetrics.get(rootPath)?.fileCount ?? 0,
  directoryCount: workspaceScanMetrics.get(rootPath)?.directoryCount ?? 0
}))
const windowLaunchContexts = new Map<number, WindowLaunchContext | null>()
const windowWorkspaceContexts = new Map<number, string | null>()
onDatabaseSyncProgress((workspace, event) => {
  for (const window of BrowserWindow.getAllWindows())
    if (windowWorkspaceContexts.get(window.id) === workspace && !window.webContents.isDestroyed())
      window.webContents.send(IPC_CHANNELS.DATABASE_SYNC_PROGRESS, event)
})
// Last document format/byte-count opened per window, attached to crash diagnostics.
const lastDocumentByWindow = new Map<number, { format: string | null; byteCount: number | null }>()
let quitting = false
let startingUi = true
let lastFocusedWindowId: number | null = null

function resetPageZoom(webContents: Electron.WebContents): void {
  if (webContents.isDestroyed()) return
  webContents.setZoomFactor(1)
}

// Tab session ownership: at most one window per workspace may write tabs.json.
// Followers (other windows on the same workspace) restore tabs but do not save.
const tabSessionOwners = new Map<string, number>()

function claimTabSessionRole(windowId: number, workspacePath: string): TabSessionRole {
  const existing = tabSessionOwners.get(workspacePath)
  if (existing === windowId) return 'owner'
  if (existing !== undefined) {
    const ownerWindow = BrowserWindow.fromId(existing)
    if (ownerWindow && !ownerWindow.isDestroyed()) {
      return 'follower'
    }
    // Stale entry — owner window was destroyed without releasing.
    tabSessionOwners.delete(workspacePath)
  }
  tabSessionOwners.set(workspacePath, windowId)
  return 'owner'
}

function findFollowerForWorkspace(workspacePath: string, excludeWindowId: number): number | null {
  // Prefer the most recently focused window if it matches.
  if (
    lastFocusedWindowId !== null &&
    lastFocusedWindowId !== excludeWindowId &&
    windowWorkspaceContexts.get(lastFocusedWindowId) === workspacePath
  ) {
    const w = BrowserWindow.fromId(lastFocusedWindowId)
    if (w && !w.isDestroyed()) return lastFocusedWindowId
  }
  for (const [windowId, ws] of windowWorkspaceContexts.entries()) {
    if (windowId === excludeWindowId) continue
    if (ws !== workspacePath) continue
    const w = BrowserWindow.fromId(windowId)
    if (w && !w.isDestroyed()) return windowId
  }
  return null
}

function sendTabSessionRoleChanged(windowId: number, payload: TabSessionRoleChangedPayload): void {
  const w = BrowserWindow.fromId(windowId)
  if (!w || w.isDestroyed()) return
  w.webContents.send(IPC_CHANNELS.TAB_SESSION_ROLE_CHANGED, payload)
}

/**
 * Release a window's ownership of `workspacePath`. If it was the owner and
 * another window on the same workspace exists, promote that window and notify
 * its renderer so it can flip to "saving" mode.
 */
function releaseTabSessionRole(windowId: number, workspacePath: string | null): void {
  if (!workspacePath) return
  if (tabSessionOwners.get(workspacePath) !== windowId) return
  tabSessionOwners.delete(workspacePath)
  const successor = findFollowerForWorkspace(workspacePath, windowId)
  if (successor !== null) {
    tabSessionOwners.set(workspacePath, successor)
    sendTabSessionRoleChanged(successor, { workspacePath, role: 'owner' })
  }
}

// Self-write tracking: the window that saved a file already holds its content,
// so that window skips events only while the disk hash still matches. Other windows with
// the same file open still hear about it and can reload or flag a conflict.
const selfWrites = new SelfWriteTracker()

const MIME_BY_EXTENSION: Record<string, string> = {
  '.md': 'text/markdown',
  '.txt': 'text/plain',
  '.log': 'text/plain',
  '.json': 'application/json',
  '.yaml': 'application/yaml',
  '.yml': 'application/yaml',
  '.toml': 'application/toml',
  '.xml': 'application/xml',
  '.ini': 'text/plain',
  '.js': 'text/javascript',
  '.jsx': 'text/javascript',
  '.ts': 'text/plain',
  '.tsx': 'text/plain',
  '.css': 'text/css',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.mjs': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.map': 'application/json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.py': 'text/x-python',
  '.sh': 'application/x-sh',
  '.sql': 'application/sql',
  '.csv': 'text/csv',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ...NOTE_MEDIA_MIME,
  '.pdf': 'application/pdf'
}

function getMimeTypeFromPath(filePath: string): string | null {
  return MIME_BY_EXTENSION[extname(filePath).toLowerCase()] ?? null
}

function parseFilePathCandidates(value: string): string[] {
  const results: string[] = []

  // Line-by-line: file:// URLs and absolute paths
  for (const line of value
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)) {
    if (line.startsWith('file://')) {
      try {
        const url = new URL(line)
        if (url.protocol === 'file:') {
          results.push(decodeURIComponent(url.pathname))
        }
      } catch {
        // skip malformed URLs
      }
    } else if (line.startsWith('/')) {
      results.push(line)
    }
  }

  // Extract paths from plist XML (macOS NSFilenamesPboardType)
  if (value.includes('<?xml') && value.includes('<string>')) {
    for (const match of value.matchAll(/<string>([^<]{1,4096})<\/string>/g)) {
      const candidate = match[1].trim()
      if (candidate.startsWith('/')) {
        results.push(candidate)
      }
    }
  }

  return results
}

function readClipboardFilePathsSnapshot(allow: (path: string) => boolean = () => true): string[] {
  const candidates = new Set<string>()

  const bookmark = clipboard.readBookmark()
  if (bookmark?.url) {
    for (const fp of parseFilePathCandidates(bookmark.url)) candidates.add(fp)
  }

  for (const fp of parseFilePathCandidates(clipboard.readText())) candidates.add(fp)

  for (const format of clipboard.availableFormats()) {
    const lower = format.toLowerCase()
    if (!lower.includes('file') && !lower.includes('url') && !lower.includes('uri')) continue

    try {
      for (const fp of parseFilePathCandidates(clipboard.read(format))) candidates.add(fp)
    } catch {
      // Some formats are not readable as text
    }

    try {
      for (const fp of parseFilePathCandidates(clipboard.readBuffer(format).toString('utf8')))
        candidates.add(fp)
    } catch {
      // Ignore binary-only clipboard representations
    }
  }

  const filePaths = Array.from(candidates).filter((fp) => allow(fp) && existsSync(fp))
  return filePaths
}

function readClipboardImportSources(owner: number): ReadEditorClipboardSourcesResult {
  try {
    const candidates = new Set<string>()

    const bookmark = clipboard.readBookmark()
    if (bookmark?.url) {
      for (const filePath of parseFilePathCandidates(bookmark.url)) {
        candidates.add(filePath)
      }
    }

    for (const filePath of parseFilePathCandidates(clipboard.readText())) {
      candidates.add(filePath)
    }

    for (const format of clipboard.availableFormats()) {
      const lowerFormat = format.toLowerCase()
      if (
        !lowerFormat.includes('file') &&
        !lowerFormat.includes('url') &&
        !lowerFormat.includes('uri')
      ) {
        continue
      }

      try {
        const value = clipboard.read(format)
        for (const filePath of parseFilePathCandidates(value)) {
          candidates.add(filePath)
        }
      } catch {
        // Some formats are not readable as text; ignore and continue.
      }

      try {
        const buffer = clipboard.readBuffer(format)
        for (const filePath of parseFilePathCandidates(buffer.toString('utf8'))) {
          candidates.add(filePath)
        }
      } catch {
        // Ignore binary-only clipboard representations.
      }
    }

    const sources = Array.from(candidates)
      .filter((path) => {
        try {
          fileAuthority.check(owner, path, 'source')
          return true
        } catch {
          return false
        }
      })
      .filter((filePath) => noteMediaKind(extname(filePath)) !== null)
      .map((filePath) => ({
        kind: 'file' as const,
        filePath
      }))

    if (sources.length) return { success: true, sources }

    const image = clipboard.readImage()
    if (!image.isEmpty()) {
      return {
        success: true,
        sources: [
          {
            kind: 'clipboard',
            fileName: 'pasted-image.png',
            mimeType: 'image/png',
            dataBase64: image.toPNG().toString('base64')
          }
        ]
      }
    }

    return { success: true, sources }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to read clipboard media'
    }
  }
}

function resolveFileViewKind(filePath: string): Extract<GetFileViewKindResult, { success: true }> {
  const extension = extname(filePath).toLowerCase()
  if (extension === '.md') {
    return { success: true, viewKind: 'editor', previewFormat: null }
  }

  const previewFormat = getPreviewFormatFromPath(filePath)
  if (previewFormat) {
    return { success: true, viewKind: 'preview', previewFormat }
  }

  return { success: true, viewKind: 'unsupported', previewFormat: null }
}

const DEFAULT_FIRST_WORKSPACE_FOLDER_NAME = 'maeknote'

function getValidLastWorkspacePath(): string | null {
  const path = store.get('lastWorkspacePath')
  if (!path) return null

  if (!existsSync(path)) {
    store.delete('lastWorkspacePath')
    return null
  }

  return path
}

function getWorkspaceDisplayName(workspacePath: string): string {
  return basename(workspacePath)
}

/** In-flight workspace-open scans keyed by the renderer's request id. */
const workspaceOpenAborts = new Map<string, AbortController>()

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

async function scanWorkspaceWithTiming(
  rootPath: string,
  reason: string,
  signal?: AbortSignal,
  onProgress?: (entries: number) => void
): Promise<FileNode[]> {
  const started = Date.now()
  const { showHiddenFiles, shownHiddenPaths, deferredFolders } = readExplorerSettings(rootPath)
  const files = await scanDirectoryAsync(rootPath, {
    showHiddenFiles,
    shownHiddenPaths,
    signal,
    onProgress,
    deferredPaths: deferredFolders
  })
  const directoryCount = files.filter((file) => file.isDir).length
  workspaceScanMetrics.set(rootPath, { fileCount: files.length, directoryCount })
  logDiagnostic({
    category: 'workspace-scan',
    reason,
    ms: Date.now() - started,
    entries: files.length,
    folders: directoryCount,
    notes: files.filter((file) => !file.isDir && file.name.toLowerCase().endsWith('.md')).length
  })
  return files
}

function emitFileOperationChange(
  windowId: number,
  rootPath: string | null,
  changes: FileChange[]
): void {
  if (!rootPath) return
  watchService.emitFileOperationChange(windowId, changes)
}

/**
 * Adds `filePath` to the renderer tree. A folder arrives with its whole
 * subtree: a delete of the move source already dropped the old children, and
 * the watcher may not be watching deep enough to report the new ones.
 */
async function emitAddedFileOperationChange(
  windowId: number,
  rootPath: string | null,
  filePath: string
): Promise<void> {
  if (!rootPath) return
  const node = watchService.createFileNode(rootPath, filePath)
  if (!node) return
  const changes: FileChange[] = [{ op: 'add', node, isDir: node.isDir }]
  if (node.isDir) {
    const { showHiddenFiles, shownHiddenPaths, deferredFolders } = readExplorerSettings(rootPath)
    const descendants = await scanDirectoryAsync(rootPath, {
      showHiddenFiles,
      shownHiddenPaths,
      startPath: filePath,
      deferredPaths: deferredFolders
    }).catch((error) => {
      console.warn('[IPC] subtree scan failed:', filePath, error)
      return [] as FileNode[]
    })
    // Parents before children, so the renderer never sees a false orphan.
    descendants.sort((a, b) => a.id.split(sep).length - b.id.split(sep).length)
    for (const child of descendants) changes.push({ op: 'add', node: child, isDir: child.isDir })
  }
  emitFileOperationChange(windowId, rootPath, changes)
}

function emitDeletedFileOperationChange(
  windowId: number,
  rootPath: string | null,
  filePath: string,
  isDir: boolean
): void {
  emitFileOperationChange(windowId, rootPath, [{ op: 'delete', path: filePath, isDir }])
}

function getValidRegisteredWorkspaces(): MaekWorkspace[] {
  const workspaces = store.get('maekWorkspaces', [])
  const validWorkspaces = workspaces
    .filter((workspace) => existsSync(workspace.path))
    .map((workspace) => ({
      ...workspace,
      name: getWorkspaceDisplayName(workspace.path)
    }))

  const shouldPersistNormalizedWorkspaces =
    validWorkspaces.length !== workspaces.length ||
    validWorkspaces.some((workspace, index) => workspace.name !== workspaces[index]?.name)

  if (shouldPersistNormalizedWorkspaces) {
    store.set('maekWorkspaces', validWorkspaces)
  }

  return validWorkspaces
}

function ensureInitialWorkspaceSetupState(): {
  lastWorkspacePath: string | null
  workspaces: MaekWorkspace[]
  hasCompletedInitialWorkspaceSetup: boolean
} {
  const lastWorkspacePath = getValidLastWorkspacePath()
  const workspaces = getValidRegisteredWorkspaces()

  let hasCompletedInitialWorkspaceSetup = store.get('hasCompletedInitialWorkspaceSetup', false)
  if (!hasCompletedInitialWorkspaceSetup && (lastWorkspacePath || workspaces.length > 0)) {
    hasCompletedInitialWorkspaceSetup = true
    store.set('hasCompletedInitialWorkspaceSetup', true)
  }

  return {
    lastWorkspacePath,
    workspaces,
    hasCompletedInitialWorkspaceSetup
  }
}

function registerWorkspaceInStore(workspace: MaekWorkspace): void {
  const workspaces = getValidRegisteredWorkspaces()
  if (!workspaces.some((existingWorkspace) => existingWorkspace.path === workspace.path)) {
    store.set('maekWorkspaces', [
      ...workspaces,
      {
        ...workspace,
        name: getWorkspaceDisplayName(workspace.path)
      }
    ])
  }
}

function isDirectoryPath(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

async function isRealPathWithinWorkspace(
  workspacePath: string,
  targetPath: string
): Promise<boolean> {
  const [workspaceRealPath, targetRealPath] = await Promise.all([
    realpath(workspacePath),
    realpath(targetPath)
  ])
  return isPathWithinWorkspace(workspaceRealPath, targetRealPath)
}

async function resolveHtmlPreviewRoot(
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

function isHtmlPreviewUrl(value: string): boolean {
  try {
    return new URL(value).protocol === `${HTML_PREVIEW_PROTOCOL}:`
  } catch {
    return false
  }
}

const externalLinks = new ExternalLinks({
  shouldConfirm: () =>
    store.get('appSettings', DEFAULT_APP_SETTINGS).confirmExternalLinks !== false,
  disableConfirmation: () => {
    const settings = store.get('appSettings', DEFAULT_APP_SETTINGS)
    store.set('appSettings', { ...settings, confirmExternalLinks: false })
  },
  confirm: async (url, ownerId) => {
    const sender = ownerId === undefined ? undefined : webContents.fromId(ownerId)
    const owner = sender ? BrowserWindow.fromWebContents(sender) : BrowserWindow.getFocusedWindow()
    const options: MessageBoxOptions = {
      type: 'question',
      title: 'Open external link',
      message: 'Open this link outside Maek Note?',
      detail: `${url}\n\nThis opens your browser or another app. Information included in the URL may be sent to the destination. HTML pages can also open links through scripts.`,
      buttons: ['Open', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      checkboxLabel: "Don't ask again for external links",
      checkboxChecked: false,
      noLink: true
    }
    const result = await (owner && !owner.isDestroyed()
      ? dialog.showMessageBox(owner, options)
      : dialog.showMessageBox(options))
    return { open: result.response === 0, dontAskAgain: result.checkboxChecked }
  },
  open: (url) => shell.openExternal(url)
})

function requestExternalUrl(value: string, ownerId?: number): void {
  void externalLinks.open(value, ownerId).catch(() => {
    logDiagnostic({ category: 'external-link-error', message: 'Failed to open external link' })
  })
}

function htmlPreviewNavigationBridge(): string {
  return String.raw`
<script>
(() => {
  const messageType = 'maek-html-preview-nav-state'
  const commandType = 'maek-html-preview-nav'
  const storageKey = '__maek_html_preview_navigation__'

  function readState() {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(storageKey) || 'null')
      if (parsed && Array.isArray(parsed.entries) && Number.isInteger(parsed.index)) {
        return parsed
      }
    } catch {
      return null
    }
    return null
  }

  function writeState(state) {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(state))
    } catch {
      return undefined
    }
  }

  function normalizeState() {
    const href = window.location.href
    const previous = readState()
    if (!previous) {
      const state = { entries: [href], index: 0 }
      writeState(state)
      return state
    }

    const entries = previous.entries.filter((entry) => typeof entry === 'string')
    let index = Math.min(Math.max(previous.index, 0), Math.max(entries.length - 1, 0))

    if (entries[index] === href) {
      const state = { entries, index }
      writeState(state)
      return state
    }

    if (entries[index + 1] === href) {
      index += 1
      const state = { entries, index }
      writeState(state)
      return state
    }

    const existingIndex = entries.lastIndexOf(href)
    if (existingIndex !== -1) {
      const state = { entries, index: existingIndex }
      writeState(state)
      return state
    }

    const nextEntries = entries.slice(0, index + 1)
    nextEntries.push(href)
    const state = { entries: nextEntries, index: nextEntries.length - 1 }
    writeState(state)
    return state
  }

  function postState() {
    const state = normalizeState()
    window.parent.postMessage(
      {
        type: messageType,
        href: window.location.href,
        canGoBack: state.index > 0,
        canGoForward: state.index < state.entries.length - 1
      },
      '*'
    )
  }

  window.addEventListener('message', (event) => {
    if (!event.data || event.data.type !== commandType) return
    const state = normalizeState()
    if (event.data.direction === 'back' && state.index > 0) {
      history.back()
    } else if (event.data.direction === 'forward' && state.index < state.entries.length - 1) {
      history.forward()
    }
  })

  function isExternalUrl(value) {
    try {
      const protocol = new URL(value, window.location.href).protocol
      return protocol === 'http:' || protocol === 'https:' || protocol === 'mailto:' || protocol === 'tel:'
    } catch {
      return false
    }
  }

  function openExternal(value) {
    const url = new URL(value, window.location.href).href
    window.parent.postMessage({ type: 'maek-html-preview-open-external', url }, '*')
  }

  document.addEventListener(
    'click',
    (event) => {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (!link) return
      const href = link.getAttribute('href')
      if (!href || !isExternalUrl(href)) return
      event.preventDefault()
      openExternal(href)
    },
    true
  )

  const originalOpen = window.open.bind(window)
  window.open = (url, target, features) => {
    if (url && isExternalUrl(url)) {
      openExternal(url)
      return null
    }
    return originalOpen(url, target, features)
  }

  window.addEventListener('popstate', () => window.setTimeout(postState, 0))
  window.addEventListener('pageshow', postState)
  document.addEventListener('click', () => window.setTimeout(postState, 0), true)
  postState()
})()
</script>`
}

function injectHtmlPreviewNavigationBridge(html: string): string {
  const bridge = htmlPreviewNavigationBridge()
  if (/<\/body\s*>/i.test(html)) {
    return html.replace(/<\/body\s*>/i, `${bridge}</body>`)
  }
  return `${html}${bridge}`
}

function sendToWebContents(ownerId: number, channel: string, payload: unknown): void {
  const target = webContents.fromId(ownerId)
  if (target && !target.isDestroyed()) target.send(channel, payload)
}

// HTML pages run on per-page origins under maek-preview://p-<hash>/_pages/…
// See docs/design-docs/html-page-runtime.md.
const customPageHost = new CustomPageHost({
  grants: new CustomPageGrants(app.getPath('userData')),
  notifyPermission: (ownerId, event) =>
    sendToWebContents(ownerId, IPC_CHANNELS.CUSTOM_PAGE_PERMISSION, event),
  notifyGrant: (ownerId, event) =>
    sendToWebContents(ownerId, IPC_CHANNELS.CUSTOM_PAGE_GRANT, event),
  getMimeType: getMimeTypeFromPath,
  assetHeaders: () => ({ 'content-security-policy': htmlPreviewCspHeader() }),
  // Activity prelude first (in <head>, before page scripts), bridge at </body>.
  transformHtml: (html) => injectHtmlPreviewNavigationBridge(withPreviewActivity(html)),
  links: {
    noteLinks: (root, path) => getWorkspaceNoteLinks(root, path),
    graph: (root, query) => getWorkspaceLinkGraph(root, query)
  },
  openNote: (ownerId, _root, path, mode) =>
    sendToWebContents(ownerId, IPC_CHANNELS.CUSTOM_PAGE_OPEN_FILE, { path, mode })
})
const browserPages = new BrowserPageServers(customPageHost)
const browserPageOwners = new Set<number>()
const customPageOwners = new Set<number>()

function customPageErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof PageError || error instanceof Error) return error.message
  return fallback
}

function registerHtmlPreviewProtocol(): void {
  protocol.handle(MEDIA_PROTOCOL, (request) => mediaStreams.handle(request))
  protocol.handle(HTML_PREVIEW_PROTOCOL, (request) => customPageHost.handle(request))

  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*', 'file://*/*'] },
    (details, callback) => {
      if (
        new URL(details.url).protocol === 'file:' &&
        details.webContentsId !== undefined &&
        details.webContentsId > 0
      ) {
        callback({ cancel: !isLegacyUiFile(details.webContentsId, details.url) })
        return
      }
      const requestDetails = details as { initiator?: string; referrer?: string }
      const initiator = requestDetails.initiator ?? ''
      const referrer = requestDetails.referrer ?? ''
      const isFromHtmlPreview =
        isHtmlPreviewUrl(initiator) || isHtmlPreviewUrl(referrer) || isHtmlPreviewUrl(details.url)
      const isNavigation =
        details.resourceType === 'mainFrame' || details.resourceType === 'subFrame'

      if (isFromHtmlPreview && isNavigation) {
        requestExternalUrl(details.url, details.webContentsId)
      }

      callback({
        cancel: isFromHtmlPreview
      })
    }
  )
}

function stopWatcherForWindow(
  windowId: number,
  meta?: { traceId?: string; reason?: string; expectedRootPath?: string | null }
): void {
  watchService.stop(windowId, meta)
}

function stopAllWindowWatchers(options: { forceKill?: boolean; reason?: string } = {}): void {
  watchService.stopAll({
    traceId: `stop-all-${Date.now()}`,
    reason: options.reason ?? 'app-cleanup',
    forceKill: options.forceKill
  })
}

function cleanupRuntimeForQuit(
  options: { forceKillWatchers?: boolean; reason?: string } = {}
): void {
  stopAllWindowWatchers({
    forceKill: options.forceKillWatchers,
    reason: options.reason ?? 'app-quit'
  })
  closeAllDatabaseDbs()
}

function getPreferredDockWorkspacePath(): string | null {
  const focusedWindow = BrowserWindow.getFocusedWindow()
  const focusedWindowId = focusedWindow?.webContents.id ?? lastFocusedWindowId
  if (focusedWindowId !== null) {
    const focusedWorkspacePath = windowWorkspaceContexts.get(focusedWindowId)
    if (focusedWorkspacePath && existsSync(focusedWorkspacePath)) {
      return focusedWorkspacePath
    }
  }

  const lastWorkspacePath = getValidLastWorkspacePath()
  if (lastWorkspacePath) return lastWorkspacePath

  return getValidRegisteredWorkspaces()[0]?.path ?? null
}

function getDockWorkspaceEntries(): MaekWorkspace[] {
  return getValidRegisteredWorkspaces()
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
}

function rebuildDockMenu(): void {
  if (process.platform !== 'darwin') return

  const workspacePath = getPreferredDockWorkspacePath()
  const workspaceEntries = getDockWorkspaceEntries()

  const workspaceMenuItems: MenuItemConstructorOptions[] =
    workspaceEntries.length > 0
      ? workspaceEntries.map((entry) => ({
          label: entry.name,
          click: () => {
            createWindow({
              launchContext: {
                workspacePath: entry.path,
                targetPath: entry.path,
                targetKind: 'workspace'
              }
            })
          }
        }))
      : [{ label: 'No workspaces available', enabled: false }]

  const dockMenu = Menu.buildFromTemplate([
    {
      label: 'New Window',
      click: () => {
        createWindow(
          workspacePath
            ? {
                launchContext: {
                  workspacePath,
                  targetPath: workspacePath,
                  targetKind: 'workspace'
                }
              }
            : undefined
        )
      }
    },
    { type: 'separator' },
    ...workspaceMenuItems
  ])

  app.dock?.setMenu(dockMenu)
}

function validateInitialFolderName(folderName: string): string | null {
  const trimmedName = folderName.trim()
  if (!trimmedName || trimmedName === '.' || trimmedName === '..') {
    return null
  }

  if (trimmedName.includes('/') || trimmedName.includes('\\')) {
    return null
  }

  return trimmedName
}

function createWindow(options?: { launchContext?: WindowLaunchContext | null }): BrowserWindow {
  // Determine initial background color based on theme to prevent white flash
  const settings = store.get('appSettings', DEFAULT_APP_SETTINGS)
  const isDark =
    settings.theme === 'dark' || (settings.theme === 'system' && nativeTheme.shouldUseDarkColors)

  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 1100,
    height: 740,
    show: false,
    autoHideMenuBar: true,
    title: 'MaekNote',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 13 },
    backgroundColor: isDark ? '#1C1B1A' : '#FFFFFF',
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      additionalArguments: [`--maek-ui-document=${encodeURIComponent(appDocumentUrl)}`],
      sandbox: false
    }
  })

  const windowId = mainWindow.webContents.id
  fileAuthority.registerWindow(windowId, options?.launchContext?.workspacePath ?? null)
  ipcSecurity.register(mainWindow.webContents)
  mainWindow.webContents.on('will-frame-navigate', (event) => {
    if (event.isMainFrame && !isAppDocument(event.url, appDocumentUrl)) event.preventDefault()
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAppDocument(url, appDocumentUrl)) event.preventDefault()
  })
  mainWindow.webContents.on('will-redirect', (event, url, _inPlace, isMainFrame) => {
    if (isMainFrame && !isAppDocument(url, appDocumentUrl)) event.preventDefault()
  })
  windowLaunchContexts.set(windowId, options?.launchContext ?? null)
  const initialWorkspace = options?.launchContext?.workspacePath ?? null
  windowWorkspaceContexts.set(windowId, initialWorkspace)
  if (initialWorkspace) {
    claimTabSessionRole(windowId, initialWorkspace)
  }

  mainWindow.on('focus', () => {
    lastFocusedWindowId = windowId
    rebuildDockMenu()
  })

  mainWindow.on('closed', () => {
    xlsxPreviewSupervisor.disposeOwner(windowId)
    deleteSnapshots.clear(windowId)
    const workspaceAtClose = windowWorkspaceContexts.get(windowId) ?? null
    releaseTabSessionRole(windowId, workspaceAtClose)
    stopWatcherForWindow(windowId)
    windowLaunchContexts.delete(windowId)
    windowWorkspaceContexts.delete(windowId)
    if (lastFocusedWindowId === windowId) {
      lastFocusedWindowId = null
    }
    rebuildDockMenu()
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.on('did-finish-load', () => {
    resetPageZoom(mainWindow.webContents)
  })

  mainWindow.webContents.on('zoom-changed', (event) => {
    event.preventDefault()
    resetPageZoom(mainWindow.webContents)
  })

  // --- Renderer lifecycle diagnostics + native recovery ---
  // A renderer that terminates cannot run the React fallback, so the main
  // process records the reason and offers an explicit reload. We never reload
  // automatically: a crash loop would otherwise repeat on the same document.
  const currentFormat = (): { format: string | null; byteCount: number | null } => ({
    format: lastDocumentByWindow.get(windowId)?.format ?? null,
    byteCount: lastDocumentByWindow.get(windowId)?.byteCount ?? null
  })

  let recoveryPending = false
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    xlsxPreviewSupervisor.disposeOwner(windowId)
    logDiagnostic({
      category: 'render-process-gone',
      windowId,
      reason: details.reason,
      exitCode: details.exitCode,
      ...currentFormat()
    })
    if (details.reason === 'clean-exit' || mainWindow.isDestroyed() || quitting || recoveryPending)
      return
    recoveryPending = true
    void dialog
      .showMessageBox(mainWindow, {
        type: 'error',
        buttons: ['Reload', 'Close Window'],
        defaultId: 0,
        cancelId: 1,
        title: 'MaekNote stopped responding',
        message: 'The editor view crashed.',
        detail: `Reason: ${details.reason}. Saved work is on disk. Unsaved edits may be lost. Reload to recover the window.`
      })
      .then((choice) => {
        if (mainWindow.isDestroyed()) return
        if (choice.response === 0) mainWindow.webContents.reload()
        else mainWindow.close()
      })
      .catch(() => {})
      .finally(() => {
        recoveryPending = false
      })
  })

  mainWindow.webContents.on('unresponsive', () => {
    logDiagnostic({ category: 'renderer-unresponsive', windowId, ...currentFormat() })
  })

  mainWindow.webContents.on('responsive', () => {
    logDiagnostic({ category: 'renderer-responsive', windowId })
  })

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, url, isMain) => {
    if (!isMain) return
    logDiagnostic({
      category: 'did-fail-load',
      windowId,
      errorCode,
      message: errorDescription,
      url
    })
  })

  mainWindow.on('closed', () => {
    lastDocumentByWindow.delete(windowId)
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    requestExternalUrl(details.url, mainWindow.webContents.id)
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadURL(APP_UI_URL)
  }

  return mainWindow
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(async () => {
  // Initialize electron-store after app is ready (required for Electron context)
  const Store =
    (ElectronStore as unknown as { default: typeof ElectronStore }).default || ElectronStore
  // Existing installs that never stored appSettings get the old body defaults
  // so their editor text does not change size after an update.
  const storeFilePath = join(app.getPath('userData'), 'maeknote-app-config.json')
  const isExistingInstall = existsSync(storeFilePath)
  store = new Store<StoreSchema>({
    name: 'maeknote-app-config',
    defaults: {
      lastWorkspacePath: null,
      hasCompletedInitialWorkspaceSetup: false,
      appSettings: isExistingInstall
        ? { ...DEFAULT_APP_SETTINGS, editor: LEGACY_EDITOR_DEFAULTS }
        : DEFAULT_APP_SETTINGS,
      workspaceFolders: [],
      maekWorkspaces: [],
      updateState: DEFAULT_PERSISTED_UPDATE_STATE,
      hasSeenOnboarding: false
    }
  })

  configureProtectedPaths([
    app.getPath('userData'),
    __dirname,
    join(__dirname, '../preload'),
    join(__dirname, '../renderer'),
    ...(app.isPackaged ? [process.resourcesPath] : [])
  ])
  fileAuthority = new FileAuthority(app.getPath('userData'), [
    ...store.get('maekWorkspaces', []).map((workspace) => workspace.path),
    ...store.get('workspaceFolders', []),
    ...[store.get('lastWorkspacePath')].filter((path): path is string => typeof path === 'string')
  ])
  filePolicy = new IpcFilePolicy(fileAuthority, app.getPath('desktop'))
  protocol.handle(APP_UI_SCHEME, (request) =>
    appUiResponse(request, join(__dirname, '../renderer'))
  )

  // Migration: workspaceFolders (string[]) → maekWorkspaces (MaekWorkspace[])
  const oldFolders = store.get('workspaceFolders')
  if (Array.isArray(oldFolders) && oldFolders.length > 0) {
    const existingWorkspaces = store.get('maekWorkspaces', [])
    if (existingWorkspaces.length === 0) {
      const migrated: MaekWorkspace[] = oldFolders.map((path) => ({
        path,
        name: basename(path)
      }))
      store.set('maekWorkspaces', migrated)
      store.set('workspaceFolders', [])
      if (is.dev) console.log(`[Migration] Migrated ${oldFolders.length} workspace folders`)
    }
  }

  ensureInitialWorkspaceSetupState()

  const getUpdateState = (): PersistedUpdateState =>
    store.get('updateState', DEFAULT_PERSISTED_UPDATE_STATE)

  const broadcastUpdateState = (state: PersistedUpdateState): void => {
    const payload: UpdateStateChangedPayload = { state }
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) {
        window.webContents.send(IPC_CHANNELS.UPDATE_STATE_CHANGED, payload)
      }
    }
  }

  const patchUpdateState = (patch: Partial<PersistedUpdateState>): PersistedUpdateState => {
    const current = getUpdateState()
    const updated: PersistedUpdateState = { ...current, ...patch }
    store.set('updateState', updated)
    broadcastUpdateState(updated)
    return updated
  }

  // Startup recovery:
  // - Recover stale transient states (checking/downloading) to prevent stuck spinner.
  // - "Later" hides only for current session; show banner again on next launch.
  const initialUpdateState = getUpdateState()
  let normalizedUpdateState = initialUpdateState
  let shouldPersistNormalizedState = false

  const isTransientStatus =
    normalizedUpdateState.status === 'checking' || normalizedUpdateState.status === 'downloading'
  const isStaleTransientStatus = isTransientStatus

  if (isStaleTransientStatus) {
    shouldPersistNormalizedState = true

    if (normalizedUpdateState.status === 'checking') {
      normalizedUpdateState = {
        ...normalizedUpdateState,
        status: 'error',
        targetVersion: null,
        userDecision: 'none',
        deferredAt: null,
        lastCheckedAt: Date.now(),
        lastError: 'Previous update check was interrupted. Please retry.',
        bannerVisible: true
      }
    } else {
      normalizedUpdateState = {
        ...normalizedUpdateState,
        status: 'available',
        userDecision: 'none',
        deferredAt: null,
        lastCheckedAt: Date.now(),
        lastError: null,
        bannerVisible: true
      }
    }
  }

  if (
    normalizedUpdateState.userDecision === 'deferred' &&
    normalizedUpdateState.status !== 'idle' &&
    normalizedUpdateState.status !== 'up-to-date'
  ) {
    shouldPersistNormalizedState = true
    normalizedUpdateState = { ...normalizedUpdateState, bannerVisible: true }
  }

  if (shouldPersistNormalizedState) {
    store.set('updateState', normalizedUpdateState)
  }

  // Set app user model id for windows
  electronApp.setAppUserModelId('com.maeknote.app')
  registerHtmlPreviewProtocol()

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // IPC Handler: Open Directory Dialog and Scan Files
  ipcMain.handle(IPC_CHANNELS.OPEN_DIRECTORY, async (_event): Promise<OpenDirectoryResult> => {
    try {
      const result = await dialog.showOpenDialog({
        properties: ['openDirectory'],
        title: 'Select a folder to open'
      })

      // User cancelled the dialog
      if (result.canceled || result.filePaths.length === 0) {
        return { success: false, error: 'cancelled', cancelled: true }
      }

      const rootPath = result.filePaths[0]
      await revalidateRequest(_event)
      fileAuthority.approveRoot(rootPath)
      const rootName = basename(rootPath)
      await initMaek(rootPath)
      const files = await scanWorkspaceWithTiming(rootPath, 'open-directory')

      // Save to session store for restore on next launch
      store.set('lastWorkspacePath', rootPath)
      rebuildDockMenu()

      return {
        success: true,
        data: { rootPath, rootName, files }
      }
    } catch (error) {
      console.error('[IPC] openDirectory error:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error occurred'
      }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.PICK_DIRECTORY,
    async (event, req: PickDirectoryRequest): Promise<PickDirectoryResult> => {
      try {
        const result = await dialog.showOpenDialog({
          properties: ['openDirectory'],
          defaultPath: req.defaultPath,
          title: req.title ?? 'Select a folder'
        })

        if (result.canceled || result.filePaths.length === 0) {
          return { success: false, error: 'cancelled', cancelled: true }
        }

        await revalidateRequest(event)
        if (req.purpose === 'workspace-parent')
          fileAuthority.approveCreationParent(event.sender.id, result.filePaths[0])
        else fileAuthority.approveRoot(result.filePaths[0])
        return { success: true, path: result.filePaths[0] }
      } catch (error) {
        console.error('[IPC] pickDirectory error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error occurred'
        }
      }
    }
  )

  // IPC Handler: Get last workspace path (with validation)
  ipcMain.handle(IPC_CHANNELS.SESSION_GET_LAST_WORKSPACE, (): LastWorkspaceResult => {
    const path = store.get('lastWorkspacePath')
    if (!path) return { valid: false, path: null }

    const valid = existsSync(path)
    if (!valid) {
      // Clear invalid path from store
      store.delete('lastWorkspacePath')
    }

    return { valid, path }
  })

  ipcMain.handle(IPC_CHANNELS.WINDOW_GET_LAUNCH_CONTEXT, (event): GetWindowLaunchContextResult => {
    try {
      return {
        success: true,
        context: windowLaunchContexts.get(event.sender.id) ?? null
      }
    } catch (error) {
      console.error('[IPC] get window launch context error:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get window launch context'
      }
    }
  })

  // IPC Handler: Set last workspace path
  ipcMain.handle(IPC_CHANNELS.SESSION_SET_LAST_WORKSPACE, (_, path: string): void => {
    store.set('lastWorkspacePath', path)
    rebuildDockMenu()
  })

  ipcMain.handle(
    IPC_CHANNELS.WINDOW_SET_WORKSPACE_CONTEXT,
    (event, req: SetWindowWorkspaceContextRequest): void => {
      const windowId = event.sender.id
      const workspacePath =
        req.workspacePath && existsSync(req.workspacePath) ? req.workspacePath : null
      const previousWorkspace = windowWorkspaceContexts.get(windowId) ?? null
      if (previousWorkspace && previousWorkspace !== workspacePath) {
        releaseTabSessionRole(windowId, previousWorkspace)
      }
      if (previousWorkspace !== workspacePath) {
        browserPages.closeOwner(windowId)
        mediaStreams.closeOwner(windowId)
        customPageHost.unmountOwner(windowId)
        xlsxPreviewSupervisor.disposeOwner(windowId)
      }
      if (windowWorkspaceContexts.get(windowId) !== workspacePath) deleteSnapshots.clear(windowId)
      fileAuthority.activate(windowId, workspacePath)
      windowWorkspaceContexts.set(windowId, workspacePath)
      if (workspacePath && workspacePath !== previousWorkspace) {
        const role = claimTabSessionRole(windowId, workspacePath)
        sendTabSessionRoleChanged(windowId, { workspacePath, role })
      }
      if (workspacePath) {
        store.set('lastWorkspacePath', workspacePath)
      }
      rebuildDockMenu()
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.TAB_SESSION_GET_ROLE,
    (event, req: GetTabSessionRoleRequest): GetTabSessionRoleResult => {
      try {
        if (!req.workspacePath) {
          return { success: false, error: 'workspacePath is required' }
        }
        const windowId = event.sender.id
        const owner = tabSessionOwners.get(req.workspacePath)
        if (owner === windowId) {
          return { success: true, role: 'owner' }
        }
        // If no owner is recorded for this workspace and this window claims it,
        // promote it to owner. This covers the case where the window's current
        // workspace isn't tracked yet (e.g. workspace opened via UI before any
        // role query), and the case where the previous owner crashed.
        if (owner === undefined && windowWorkspaceContexts.get(windowId) === req.workspacePath) {
          const role = claimTabSessionRole(windowId, req.workspacePath)
          return { success: true, role }
        }
        return { success: true, role: 'follower' }
      } catch (error) {
        console.error('[IPC] get tab session role error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to get tab session role'
        }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.WINDOW_SET_PINCH_ZOOM_ENABLED,
    async (event, req: SetPinchZoomEnabledRequest): Promise<void> => {
      resetPageZoom(event.sender)

      if (req.enabled) {
        await event.sender.setVisualZoomLevelLimits(1, 3)
        return
      }

      await event.sender.setVisualZoomLevelLimits(1, 1)
      resetPageZoom(event.sender)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.WINDOW_OPEN_WORKSPACE_IN_NEW_WINDOW,
    (_, req: OpenWorkspaceInNewWindowRequest): OpenInNewWindowResult => {
      try {
        if (!existsSync(req.workspacePath) || !isDirectoryPath(req.workspacePath)) {
          return { success: false, error: 'Workspace path does not exist' }
        }

        createWindow({
          launchContext: {
            workspacePath: req.workspacePath,
            targetPath: req.workspacePath,
            targetKind: 'workspace'
          }
        })
        return { success: true }
      } catch (error) {
        console.error('[IPC] open workspace in new window error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to open workspace in new window'
        }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.WINDOW_OPEN_PATH_IN_NEW_WINDOW,
    (_, req: OpenPathInNewWindowRequest): OpenInNewWindowResult => {
      try {
        if (!existsSync(req.workspacePath) || !isDirectoryPath(req.workspacePath)) {
          return { success: false, error: 'Workspace path does not exist' }
        }

        if (!existsSync(req.targetPath)) {
          return { success: false, error: 'Target path does not exist' }
        }

        if (!isPathWithinWorkspace(req.workspacePath, req.targetPath)) {
          return { success: false, error: 'Target path must be inside the current workspace' }
        }

        createWindow({
          launchContext: {
            workspacePath: req.workspacePath,
            targetPath: req.targetPath,
            targetKind: req.targetKind
          }
        })
        return { success: true }
      } catch (error) {
        console.error('[IPC] open path in new window error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to open path in new window'
        }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.WINDOW_OPEN_EXTERNAL_URL,
    async (event, req: OpenExternalUrlRequest): Promise<OpenExternalUrlResult> => {
      try {
        if (!isExternalAppUrl(req.url)) {
          return { success: false, error: 'Unsupported external URL' }
        }
        await externalLinks.open(req.url, event.sender.id)
        return { success: true }
      } catch (error) {
        console.error('[IPC] open external URL error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to open external URL'
        }
      }
    }
  )

  // IPC Handler: Open workspace by path (no dialog)
  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_OPEN_PATH,
    async (event, req: OpenWorkspacePathRequest): Promise<OpenWorkspacePathResult> => {
      const controller = new AbortController()
      if (req.requestId) workspaceOpenAborts.set(req.requestId, controller)
      try {
        const { path: rootPath } = req

        if (!existsSync(rootPath)) {
          store.delete('lastWorkspacePath')
          const workspaces = store.get('maekWorkspaces', [])
          const updated = workspaces.filter((w) => w.path !== rootPath)
          if (updated.length !== workspaces.length) {
            store.set('maekWorkspaces', updated)
          }
          rebuildDockMenu()
          return { success: false, error: 'Path does not exist', invalidPath: true }
        }

        const rootName = basename(rootPath)
        await initMaek(rootPath)
        const { requestId } = req
        const sender = event.sender
        const files = await scanWorkspaceWithTiming(
          rootPath,
          'open-workspace-path',
          controller.signal,
          requestId
            ? (entries) => {
                if (sender.isDestroyed()) return
                const progress: WorkspaceScanProgressEvent = { requestId, entries }
                sender.send(IPC_CHANNELS.WORKSPACE_SCAN_PROGRESS, progress)
              }
            : undefined
        )

        return { success: true, data: { rootPath, rootName, files } }
      } catch (error) {
        if (isAbortError(error)) {
          return { success: false, error: 'Cancelled', cancelled: true }
        }
        console.error('[IPC] openWorkspacePath error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error occurred'
        }
      } finally {
        if (req.requestId) workspaceOpenAborts.delete(req.requestId)
      }
    }
  )

  // IPC Handler: Abort the scan of an in-flight workspace open
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_CANCEL_OPEN, (_, req: { requestId: string }): void => {
    workspaceOpenAborts.get(req.requestId)?.abort()
  })

  // IPC Handlers: Per-workspace explorer settings (hidden files)
  ipcMain.handle(
    IPC_CHANNELS.EXPLORER_GET_SETTINGS,
    (_, req: { rootPath: string }): GetExplorerSettingsResult => {
      try {
        return { success: true, settings: readExplorerSettings(req.rootPath) }
      } catch (err) {
        return { success: false, error: err instanceof Error ? err.message : 'Failed to read' }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.EXPLORER_LIST_HIDDEN,
    async (_, req: { rootPath: string }): Promise<ListHiddenEntriesResult> => {
      try {
        if (!existsSync(req.rootPath)) return { success: false, error: 'Workspace not found' }
        const { shownHiddenPaths } = readExplorerSettings(req.rootPath)
        const { entries, truncated } = await listHiddenEntries(req.rootPath, shownHiddenPaths)
        return { success: true, entries, truncated }
      } catch (err) {
        console.error('[IPC] list hidden entries error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to list hidden files'
        }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.EXPLORER_SET_SETTINGS,
    (_, req: SetExplorerSettingsRequest): SetExplorerSettingsResult => {
      try {
        if (!existsSync(req.rootPath)) return { success: false, error: 'Workspace not found' }
        const settings = writeExplorerSettings(req.rootPath, req.settings)
        // Every window on this workspace re-watches with the new hidden policy.
        watchService.applyExplorerSettings(req.rootPath)
        return { success: true, settings }
      } catch (err) {
        console.error('[IPC] set explorer settings error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to save explorer settings'
        }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_GET_BOOTSTRAP_STATE,
    (): GetWorkspaceBootstrapStateResult => {
      try {
        const { lastWorkspacePath, workspaces, hasCompletedInitialWorkspaceSetup } =
          ensureInitialWorkspaceSetupState()

        return {
          success: true,
          state: {
            requiresSetup:
              !hasCompletedInitialWorkspaceSetup && !lastWorkspacePath && workspaces.length === 0,
            suggestedRootPath: app.getPath('desktop'),
            defaultFolderName: DEFAULT_FIRST_WORKSPACE_FOLDER_NAME
          }
        }
      } catch (error) {
        console.error('[IPC] get bootstrap state error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to determine bootstrap state'
        }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_CREATE_INITIAL,
    async (_, req: CreateInitialWorkspaceRequest): Promise<CreateInitialWorkspaceResult> => {
      try {
        const normalizedFolderName = validateInitialFolderName(req.folderName)
        if (!normalizedFolderName) {
          return { success: false, error: 'Folder name is invalid', code: 'INVALID_NAME' }
        }

        if (!existsSync(req.parentPath)) {
          return {
            success: false,
            error: 'Selected parent folder does not exist',
            code: 'INVALID_PARENT'
          }
        }

        const parentStats = await stat(req.parentPath)
        if (!parentStats.isDirectory()) {
          return {
            success: false,
            error: 'Selected parent path is not a folder',
            code: 'INVALID_PARENT'
          }
        }

        const workspacePath = join(req.parentPath, normalizedFolderName)
        assertPublicPath(workspacePath)
        if (existsSync(workspacePath)) {
          return {
            success: false,
            error: 'A folder with that name already exists in the selected location',
            code: 'ALREADY_EXISTS'
          }
        }

        await mkdir(workspacePath, { recursive: false })
        fileAuthority.approveRoot(workspacePath)
        await initMaek(workspacePath)
        await seedOnboardingGuide(workspacePath)

        const workspace: MaekWorkspace = {
          path: workspacePath,
          name: getWorkspaceDisplayName(workspacePath)
        }

        registerWorkspaceInStore(workspace)
        store.set('lastWorkspacePath', workspacePath)
        store.set('hasCompletedInitialWorkspaceSetup', true)
        rebuildDockMenu()

        return {
          success: true,
          data: {
            rootPath: workspacePath,
            rootName: basename(workspacePath),
            files: await scanWorkspaceWithTiming(workspacePath, 'create-initial-workspace')
          },
          workspace
        }
      } catch (error) {
        console.error('[IPC] create initial workspace error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to create initial workspace',
          code: 'UNKNOWN'
        }
      }
    }
  )

  // IPC Handler: Start watching a directory
  ipcMain.handle(IPC_CHANNELS.WATCH_START, (event, rootPath: string): { success: boolean } => {
    const windowId = event.sender.id
    const webContents = event.sender

    // Helper: notify renderer that a database's rows have been re-indexed.
    const notifyDatabaseRowsChanged = (databaseId: string): void => {
      if (!webContents.isDestroyed()) {
        webContents.send(IPC_CHANNELS.DB_ROWS_CHANGED, { workspacePath: rootPath, databaseId })
      }
    }

    watchService.start(windowId, webContents, rootPath, {
      // Tree-structure changes (add/delete) via EventDam
      onTreeChanges: (changes: FileChangeList) => {
        if (!webContents.isDestroyed()) {
          webContents.send(IPC_CHANNELS.FILE_CHANGES, changes)
        }
        // Forward add/delete events to the database layer so indexed folders stay in sync.
        for (const change of changes.changes) {
          const absolutePath = change.op === 'add' ? change.node?.id : change.path
          if (!absolutePath) continue
          const eventKind = change.op === 'add' ? 'add' : 'unlink'
          // The backlink index follows every note, including those inside a folder
          // that was added or removed as a whole.
          void (
            change.isDir
              ? handleBacklinkFolderEvent(rootPath, eventKind, absolutePath)
              : handleBacklinkFileEvent(rootPath, eventKind, absolutePath)
          ).catch((error) => console.error('[backlinks] watcher event failed:', error))
          if (change.isDir) continue
          void handleDatabaseFileEvent(rootPath, eventKind, absolutePath).then((touched) =>
            touched.forEach(notifyDatabaseRowsChanged)
          )
        }
      },
      // File content changes (bypasses EventDam)
      onContentChanged: (filePath: string) => {
        // Update SQLite index even for self-writes so aggregates stay fresh,
        // but only broadcast the content change to other subscribers when it
        // wasn't our own write (to avoid reload loops in the open editor tab).
        void handleDatabaseFileEvent(rootPath, 'change', filePath).then((touched) =>
          touched.forEach(notifyDatabaseRowsChanged)
        )
        void handleBacklinkFileEvent(rootPath, 'change', filePath).catch((error) =>
          console.error('[backlinks] content change failed:', error)
        )

        void selfWrites.matches(filePath, webContents.id).then((selfWrite) => {
          if (!webContents.isDestroyed() && !selfWrite)
            webContents.send(IPC_CHANNELS.FILE_CONTENT_CHANGED, filePath)
        })
      },
      onStatus: (status, degradedRoots) => {
        if (webContents.isDestroyed()) return
        const payload: WatchStatusEvent = { rootPath, status, degradedRoots }
        webContents.send(IPC_CHANNELS.WATCH_STATUS, payload)
      }
    })

    // Index links on open: only notes changed since the last session are read.
    void reconcileWorkspaceBacklinks(rootPath).catch((error) =>
      console.error('[backlinks] reconcile failed:', error)
    )

    return { success: true }
  })

  ipcMain.handle(
    IPC_CHANNELS.WATCH_UPDATE_SCOPE,
    (event, scope: WatchScope): { success: boolean } => {
      return { success: watchService.updateScope(event.sender.id, scope) }
    }
  )

  // IPC Handler: Stop watching
  ipcMain.handle(
    IPC_CHANNELS.WATCH_STOP,
    (event, req: StopWatchingRequest = {}): { success: boolean } => {
      stopWatcherForWindow(event.sender.id, {
        traceId: req.traceId,
        reason: req.reason ?? 'renderer-stopWatching',
        expectedRootPath: req.expectedRootPath ?? null
      })
      return { success: true }
    }
  )

  // IPC Handler: Partial rescan of a single directory.
  // Used by the renderer's orphan-recovery flow to rebuild a branch when
  // chokidar drops `addDir` events. See `rescanDirectoryShallow` for details.
  ipcMain.handle(
    IPC_CHANNELS.FS_RESCAN_DIRECTORY,
    async (event, req: RescanDirectoryRequest): Promise<RescanDirectoryResult> => {
      try {
        const watcherRoot = watchService.getRootPath(event.sender.id)
        if (!watcherRoot || watcherRoot !== req.rootPath) {
          return { success: false, error: 'Workspace mismatch' }
        }
        const normalizedTarget = resolve(req.absPath)
        const normalizedRoot = resolve(req.rootPath)
        const isInside =
          normalizedTarget === normalizedRoot || normalizedTarget.startsWith(normalizedRoot + sep)
        if (!isInside) {
          return { success: false, error: 'Path outside workspace' }
        }
        const changes = await rescanDirectoryShallow(normalizedTarget, normalizedRoot)
        // Override the `rootPath` so the renderer's workspace-match guard
        // accepts the batch (rescanDirectoryShallow defaults to absPath).
        const payload: FileChangeList = { ...changes, rootPath: req.rootPath }
        return { success: true, changes: payload }
      } catch (error) {
        console.error('[IPC] rescanDirectory error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  // IPC Handler: read one folder's whole subtree (a folder loaded when opened).
  ipcMain.handle(
    IPC_CHANNELS.FS_SCAN_FOLDER,
    async (event, req: ScanFolderRequest): Promise<ScanFolderResult> => {
      try {
        const rootPath =
          watchService.getRootPath(event.sender.id) ??
          windowWorkspaceContexts.get(event.sender.id) ??
          null
        if (!rootPath || rootPath !== req.rootPath) {
          return { success: false, error: 'Workspace mismatch' }
        }
        const target = resolve(req.absPath)
        if (!target.startsWith(resolve(rootPath) + sep)) {
          return { success: false, error: 'Path outside workspace' }
        }
        const { showHiddenFiles, shownHiddenPaths, deferredFolders } =
          readExplorerSettings(rootPath)
        const files = await scanDirectoryAsync(rootPath, {
          showHiddenFiles,
          shownHiddenPaths,
          startPath: target,
          deferredPaths: deferredFolders
        })
        return { success: true, files }
      } catch (error) {
        console.error('[IPC] scanFolder error:', error)
        return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
      }
    }
  )

  // IPC Handler: Compare visible folders with disk and return the difference.
  // Catches events the watcher dropped or never watched (reduced mode depth).
  ipcMain.handle(
    IPC_CHANNELS.FS_RECONCILE_DIRECTORIES,
    async (event, req: ReconcileDirectoriesRequest): Promise<ReconcileDirectoriesResult> => {
      try {
        const watcherRoot = watchService.getRootPath(event.sender.id)
        if (!watcherRoot || watcherRoot !== req.rootPath) {
          return { success: false, error: 'Workspace mismatch' }
        }
        if (!watchService.checkRootAvailable(event.sender.id))
          return { success: false, error: 'Workspace folder not found' }
        const changes = await reconcileDirectories(req.rootPath, req.directories)
        return { success: true, changes }
      } catch (error) {
        console.error('[IPC] reconcileDirectories error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  // IPC Handler: Full workspace rescan triggered by the manual refresh button.
  ipcMain.handle(
    IPC_CHANNELS.FS_RESCAN_WORKSPACE,
    async (event): Promise<RescanWorkspaceResult> => {
      try {
        // Before its watcher starts (a tree still loading), the window's
        // workspace context names the root.
        const watchedRoot = watchService.getRootPath(event.sender.id)
        const rootPath = watchedRoot ?? windowWorkspaceContexts.get(event.sender.id) ?? null
        if (!rootPath) {
          return { success: false, error: 'No active workspace' }
        }
        if (
          watchedRoot ? !watchService.checkRootAvailable(event.sender.id) : !existsSync(rootPath)
        ) {
          return { success: false, error: 'Workspace path no longer exists' }
        }
        // A manual refresh is also the way back from a watcher that gave up.
        if (watchedRoot) watchService.retryFailed(event.sender.id)
        const rootName = basename(rootPath)
        const files = await scanWorkspaceWithTiming(rootPath, 'rescan-workspace')
        return { success: true, data: { rootPath, rootName, files } }
      } catch (error) {
        console.error('[IPC] rescanWorkspace error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  // IPC Handler: Move file or folder
  ipcMain.handle(
    IPC_CHANNELS.FILE_MOVE,
    async (event, req: MoveFileRequest): Promise<MoveFileResult> => {
      if (!watchService.checkRootAvailable(event.sender.id))
        return { success: false, error: 'Workspace folder not found', code: 'UNKNOWN' }
      const { sourcePath, destPath } = req

      // Pre-flight validation
      const validation = validateMove(sourcePath, destPath)
      if (!validation.valid) {
        return {
          success: false,
          error: validation.errorMessage!,
          code: validation.errorCode!
        }
      }

      // Execute the move
      try {
        const sourceStat = statSync(sourcePath)
        await rename(sourcePath, destPath)

        // Keep the database registry in sync when a registered database folder
        // (or any of its ancestors) is moved inside the watched workspace.
        // Without this, `databases.folder_path` still points at the old
        // location and the folder appears "not registered" until a manual
        // reload.
        const rootPath = watchService.getRootPath(event.sender.id)
        if (rootPath) {
          const toWorkspaceRelative = (absolute: string): string | null => {
            const rel = relative(rootPath, absolute)
            if (!rel || rel.startsWith('..') || rel.includes(`..${sep}`)) return null
            return rel.split(sep).join('/')
          }

          const oldRel = toWorkspaceRelative(sourcePath)
          const newRel = toWorkspaceRelative(destPath)
          if (oldRel !== null && newRel !== null && oldRel !== newRel) {
            // Saving grants for HTML pages follow the page and its folders.
            await customPageHost.movePaths(rootPath, oldRel, newRel).catch((grantErr) => {
              console.error('[IPC] file move: failed to move page grants:', grantErr)
            })
            try {
              const db = await getDatabaseDb(rootPath)
              const changed = updateDatabaseFolderPrefix(db, oldRel, newRel)
              if (changed > 0 && !event.sender.isDestroyed()) {
                event.sender.send(IPC_CHANNELS.DB_REGISTRY_CHANGED, { workspacePath: rootPath })
              }
            } catch (dbErr) {
              console.error('[IPC] file move: failed to update database registry:', dbErr)
            }
          }
        }
        // Links that pointed at the old path, and the moved notes' own relative
        // links, are rewritten so they still reach their targets.
        const linksUpdated = rootPath
          ? await updateWorkspaceLinksAfterMove(rootPath, sourcePath, destPath).catch((linkErr) => {
              console.error('[IPC] file move: failed to update links:', linkErr)
              return null
            })
          : null
        emitFileOperationChange(event.sender.id, rootPath, [
          { op: 'delete', path: sourcePath, isDir: sourceStat.isDirectory() }
        ])
        await emitAddedFileOperationChange(event.sender.id, rootPath, destPath)

        return {
          success: true,
          ...(linksUpdated?.files.length
            ? { linksUpdated: { files: linksUpdated.files, links: linksUpdated.links } }
            : {})
        }
      } catch (err) {
        console.error('[IPC] file move error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to move file',
          code: 'UNKNOWN'
        }
      }
    }
  )

  // IPC Handler: Read file content
  ipcMain.handle(
    IPC_CHANNELS.FILE_READ,
    async (event, req: ReadFileRequest): Promise<ReadFileResult> => {
      try {
        const { filePath } = req
        if (!existsSync(filePath)) {
          return { success: false, error: 'File not found' }
        }

        const ticket = ipcSecurity.capture(event)
        return await readDocumentFile(filePath, getMimeTypeFromPath(filePath), () => {
          ipcSecurity.current(ticket)
          fileAuthority.check(event.sender.id, filePath)
        })
      } catch (err) {
        console.error('[IPC] file read error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to read file'
        }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.FILE_GET_VIEW_KIND,
    async (_, req: GetFileViewKindRequest): Promise<GetFileViewKindResult> => {
      try {
        const { filePath } = req
        if (!existsSync(filePath)) {
          return { success: false, error: 'File not found' }
        }

        const fileStat = await stat(filePath)
        if (!fileStat.isFile()) {
          return { success: false, error: 'Not a file' }
        }

        return resolveFileViewKind(filePath)
      } catch (err) {
        console.error('[IPC] file get view kind error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to resolve file view kind'
        }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.FILE_READ_PREVIEW_SOURCE,
    async (event, req: ReadPreviewSourceRequest): Promise<ReadPreviewSourceResult> => {
      try {
        const { filePath } = req
        if (!existsSync(filePath)) {
          return { success: false, error: 'File not found' }
        }

        const fileStat = await stat(filePath)
        if (!fileStat.isFile()) {
          return { success: false, error: 'Not a file' }
        }

        const previewFormat = getPreviewFormatFromPath(filePath)
        const preferredFormat =
          previewFormat === 'html' && req.preferredFormat === 'code'
            ? req.preferredFormat
            : undefined
        const workspacePath = windowWorkspaceContexts.get(event.sender.id)
        const ownerId = event.sender.id
        const mountHtmlPage =
          previewFormat === 'html' && preferredFormat !== 'code'
            ? async (): Promise<CustomPageMountInfo> => {
                const previewRootPath = await resolveHtmlPreviewRoot(workspacePath, filePath)
                await revalidateRequest(event)
                if (!customPageOwners.has(ownerId)) {
                  customPageOwners.add(ownerId)
                  event.sender.once('destroyed', () => {
                    customPageOwners.delete(ownerId)
                    browserPages.closeOwner(ownerId)
                    customPageHost.unmountOwner(ownerId)
                  })
                }
                const mounted = await customPageHost.mount({
                  root: previewRootPath,
                  entryPath: filePath,
                  ownerId,
                  // Files outside the workspace are only viewed.
                  writable: workspacePath ? previewRootPath === resolve(workspacePath) : false
                })
                try {
                  await revalidateRequest(event)
                  return mounted
                } catch (error) {
                  customPageHost.unmount(ownerId, mounted.mountId)
                  throw error
                }
              }
            : undefined

        const result = await resolvePreviewSource(filePath, getMimeTypeFromPath, {
          mountHtmlPage,
          preferredFormat
        })
        await revalidateRequest(event)
        if (result.success) fileAuthority.rememberReadFile(ownerId, filePath)
        return result
      } catch (err) {
        console.error('[IPC] file read preview source error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to read preview source'
        }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.MEDIA_OPEN_STREAM,
    async (event, { filePath }: { filePath: string }): Promise<OpenMediaStreamResult> => {
      try {
        const ticket = ipcSecurity.capture(event)
        const owner = event.sender.id
        const stream = await mediaStreams.open(owner, filePath, (path) => {
          ipcSecurity.current(ticket)
          authorizeMediaPath((target) => fileAuthority.check(owner, target), filePath, path)
          fileAuthority.rememberReadFile(owner, path)
        })
        return { success: true, ...stream }
      } catch (error) {
        return { success: false, error: describeMediaOpenError(error) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.MEDIA_CLOSE_STREAM, (event, token: unknown): void => {
    if (typeof token === 'string') mediaStreams.close(event.sender.id, token)
  })

  // HTML page runtime: the renderer that shows a page manages its mount and
  // answers its save requests. Pages themselves cannot reach IPC.
  ipcMain.handle(
    IPC_CHANNELS.CUSTOM_PAGE_OPEN_BROWSER,
    async (event, req: OpenBrowserPageRequest) => {
      const ownerId = event.sender.id
      let mounted: CustomPageMountInfo | undefined
      try {
        if (typeof req.filePath !== 'string') throw new Error('Invalid page path')
        const workspace = windowWorkspaceContexts.get(ownerId)
        const root = await resolveHtmlPreviewRoot(workspace, req.filePath)
        await revalidateRequest(event)
        mounted = await browserPages.open({
          root,
          entryPath: req.filePath,
          ownerId,
          writable: Boolean(workspace && root === resolve(workspace))
        })
        await revalidateRequest(event)
        if (event.sender.isDestroyed() || windowWorkspaceContexts.get(ownerId) !== workspace) {
          throw new Error('Workspace changed while opening the browser page')
        }
        if (!browserPageOwners.has(ownerId)) {
          browserPageOwners.add(ownerId)
          event.sender.once('destroyed', () => {
            browserPageOwners.delete(ownerId)
            browserPages.closeOwner(ownerId)
          })
        }
        await shell.openExternal(mounted.pageUrl)
        return { success: true, page: mounted }
      } catch (error) {
        if (mounted) browserPages.close(ownerId, mounted.mountId)
        return {
          success: false,
          error: customPageErrorMessage(error, 'Failed to open browser page')
        }
      }
    }
  )
  ipcMain.handle(IPC_CHANNELS.CUSTOM_PAGE_STOP_BROWSER, (event, req: StopBrowserPageRequest) =>
    browserPages.close(event.sender.id, req.mountId)
  )
  ipcMain.handle(IPC_CHANNELS.CUSTOM_PAGE_UNMOUNT, (event, req: { mountId: string }): void => {
    customPageHost.unmount(event.sender.id, req.mountId)
  })

  ipcMain.handle(
    IPC_CHANNELS.CUSTOM_PAGE_STATE,
    async (event, req: { mountId: string }): Promise<CustomPageStateResult> => {
      try {
        return { success: true, state: await customPageHost.state(event.sender.id, req.mountId) }
      } catch (err) {
        return { success: false, error: customPageErrorMessage(err, 'Failed to read page state') }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.CUSTOM_PAGE_DECIDE,
    async (event, req: CustomPageDecideRequest): Promise<CustomPageActionResult> => {
      try {
        await customPageHost.decide(event.sender.id, req.requestId, req.allow === true)
        return { success: true }
      } catch (err) {
        return { success: false, error: customPageErrorMessage(err, 'Failed to answer the page') }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.CUSTOM_PAGE_SET_GRANT,
    async (event, req: CustomPageSetGrantRequest): Promise<CustomPageActionResult> => {
      try {
        await customPageHost.setGrant(event.sender.id, req.mountId, req.granted === true)
        return { success: true }
      } catch (err) {
        return { success: false, error: customPageErrorMessage(err, 'Failed to update saving') }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.CUSTOM_PAGE_IS_SELF_SAVE,
    async (event, req: { filePath: string }): Promise<boolean> => {
      try {
        return await customPageHost.isSelfSave(event.sender.id, req.filePath)
      } catch {
        return false
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.FILE_OPEN_IN_DEFAULT_APP,
    async (event, req: OpenFileInDefaultAppRequest): Promise<OpenFileInDefaultAppResult> => {
      try {
        const { filePath } = req
        const workspacePath = windowWorkspaceContexts.get(event.sender.id)

        if (!existsSync(filePath)) {
          return { success: false, error: 'File not found' }
        }

        const fileStat = await stat(filePath)
        if (!fileStat.isFile()) {
          return { success: false, error: 'Not a file' }
        }

        if (workspacePath) {
          const isInsideWorkspace = await isRealPathWithinWorkspace(workspacePath, filePath)
          if (!isInsideWorkspace) {
            return { success: false, error: 'File must be inside the current workspace' }
          }
        }

        if (
          [
            '.exe',
            '.com',
            '.bat',
            '.cmd',
            '.ps1',
            '.sh',
            '.command',
            '.app',
            '.desktop',
            '.msi',
            '.vbs',
            '.jar',
            '.scr',
            '.lnk',
            '.url'
          ].includes(extname(filePath).toLowerCase()) ||
          (!extname(filePath) && (fileStat.mode & 0o111) !== 0)
        ) {
          const owner = BrowserWindow.fromWebContents(event.sender)
          const options = {
            type: 'warning' as const,
            message: 'Open a file that may run a program?',
            detail: filePath,
            buttons: ['Open', 'Cancel'],
            defaultId: 1,
            cancelId: 1
          }
          const choice = await (owner
            ? dialog.showMessageBox(owner, options)
            : dialog.showMessageBox(options))
          if (choice.response !== 0) return { success: true }
          await revalidateRequest(event)
        }
        const error = await shell.openPath(filePath)
        return error ? { success: false, error } : { success: true }
      } catch (err) {
        console.error('[IPC] open file in default app error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to open file'
        }
      }
    }
  )

  // IPC Handler: Write file content
  ipcMain.handle(
    IPC_CHANNELS.FILE_WRITE,
    async (event, req: WriteFileRequest): Promise<WriteFileResult> => {
      const { filePath, content, base, force, createOnly } = req
      // Mark before writing: the watcher can report the change before the
      // rename call returns.
      selfWrites.mark(filePath, event.sender.id, content)
      try {
        const ticket = ipcSecurity.capture(event)
        const baseline = await writeFileSafely(filePath, content, {
          base,
          force,
          createOnly,
          authorize: () => {
            ipcSecurity.current(ticket)
            fileAuthority.check(event.sender.id, filePath, 'write')
          }
        })
        return { success: true, baseline }
      } catch (err) {
        const failure = toSafeWriteError(err, filePath)
        if (failure.code !== 'CONFLICT_CHANGED' && failure.code !== 'CONFLICT_DELETED') {
          console.error('[IPC] file write error:', err)
        }
        return { success: false, error: failure.message, code: failure.code }
      }
    }
  )

  // IPC Handler: Delete file or folder (move to trash)
  ipcMain.handle(
    IPC_CHANNELS.FILE_DELETE,
    async (event, req: DeleteFileRequest): Promise<DeleteFileResult> => {
      if (!watchService.checkRootAvailable(event.sender.id))
        return { success: false, error: 'Workspace folder not found', code: 'UNKNOWN' }
      let undoToken: string | null = null
      try {
        const { filePath } = req
        if (!(await createExactCaseProbe().exists(filePath))) {
          return { success: false, error: 'File not found', code: 'NOT_FOUND' }
        }
        const targetStat = lstatSync(filePath)
        undoToken =
          req.captureUndo && !req.permanent
            ? await deleteSnapshots.capture(filePath, event.sender.id)
            : null
        if (req.requireUndo && !undoToken)
          return {
            success: false,
            code: 'UNKNOWN',
            error: 'This item exceeds the undo snapshot limits'
          }
        await revalidateRequest(event)
        if (req.permanent) {
          await rm(filePath, { recursive: true, force: false })
        } else {
          try {
            await shell.trashItem(filePath)
          } catch (trashErr) {
            if (undoToken) deleteSnapshots.discard([undoToken], event.sender.id)
            console.error('[IPC] file delete: trash failed:', trashErr)
            return {
              success: false,
              error: trashErr instanceof Error ? trashErr.message : 'Failed to move to Trash',
              code: 'TRASH_FAILED'
            }
          }
        }
        const deleteRootPath = watchService.getRootPath(event.sender.id)
        if (deleteRootPath && isPathWithinWorkspace(deleteRootPath, filePath)) {
          const deletedRel = relative(deleteRootPath, filePath).split(sep).join('/')
          if (deletedRel && !deletedRel.startsWith('..')) {
            await customPageHost.removePaths(deleteRootPath, [deletedRel]).catch((grantErr) => {
              console.error('[IPC] file delete: failed to remove page grants:', grantErr)
            })
          }
        }
        emitDeletedFileOperationChange(
          event.sender.id,
          watchService.getRootPath(event.sender.id),
          filePath,
          targetStat.isDirectory()
        )
        return { success: true, undoToken }
      } catch (err) {
        if (undoToken) deleteSnapshots.discard([undoToken], event.sender.id)
        console.error('[IPC] file delete error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to delete',
          code: 'UNKNOWN'
        }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.FILE_DISCARD_SNAPSHOTS, (event, { tokens }: { tokens: string[] }) => {
    deleteSnapshots.discard(tokens, event.sender.id)
  })
  ipcMain.handle(
    IPC_CHANNELS.FILE_VALIDATE_UNDO,
    async (event, req: { paths: string[]; tokens: string[] }) => {
      const probe = createExactCaseProbe()
      const paths = Object.fromEntries(
        await Promise.all(
          req.paths.map(async (path) => [
            path,
            {
              exists: await probe.exists(path),
              occupied: existsSync(path) || (await probe.exists(path)),
              fingerprint: await fileFingerprint(path)
            }
          ])
        )
      )
      return {
        paths,
        tokens: Object.fromEntries(
          req.tokens.map((token) => [token, deleteSnapshots.has(token, event.sender.id)])
        )
      }
    }
  )
  ipcMain.handle(
    IPC_CHANNELS.FILE_RESTORE_SNAPSHOT,
    async (event, { token }: { token: string }) => {
      try {
        const ticket = ipcSecurity.capture(event)
        const path = await deleteSnapshots.restore(token, event.sender.id, (target) => {
          ipcSecurity.current(ticket)
          fileAuthority.check(event.sender.id, target, 'write', true)
        })
        const root = watchService.getRootPath(event.sender.id)
        await emitAddedFileOperationChange(event.sender.id, root, path)
        if (root) event.sender.send(IPC_CHANNELS.DB_REGISTRY_CHANGED, { workspacePath: root })
        return { success: true }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Restore failed'
        return {
          success: false,
          error: message,
          code: message === 'CONFLICT_EXISTS' ? 'CONFLICT_EXISTS' : 'UNKNOWN'
        }
      }
    }
  )

  // IPC Handler: batch metadata for visible-tab drift checks.
  ipcMain.handle(
    IPC_CHANNELS.FS_STAT_BATCH,
    async (event, paths: string[]): Promise<Array<FileDiskStat | null>> => {
      return workspaceStatBatch(windowWorkspaceContexts.get(event.sender.id), paths)
    }
  )

  // IPC Handler: existence check for a batch of paths inside the window's
  // workspace root. `exact` (default) compares names exactly: orphan tabs use it
  // to confirm an external delete. `openable` asks the file system, which on
  // macOS ignores case and NFC/NFD: missing note links use it, so a link is
  // marked missing only when opening it would fail.
  ipcMain.handle(
    IPC_CHANNELS.FS_PATHS_EXIST,
    async (event, paths: string[], options?: PathsExistOptions): Promise<boolean[]> => {
      const root = watchService.getRootPath(event.sender.id)
      return workspacePathsExist(root, paths, options)
    }
  )

  ipcMain.handle(IPC_CHANNELS.FILE_REVEAL, async (_event, req: RevealFileRequest) => {
    if (typeof req.filePath !== 'string' || !existsSync(req.filePath)) {
      return { success: false, error: 'File not found' }
    }
    shell.showItemInFolder(req.filePath)
    return { success: true }
  })

  // IPC Handler: Copy file or folder (duplicate with auto-naming)
  ipcMain.handle(
    IPC_CHANNELS.FILE_COPY,
    async (event, req: CopyFileRequest): Promise<CopyFileResult> => {
      if (!watchService.checkRootAvailable(event.sender.id))
        return { success: false, error: 'Workspace folder not found' }
      try {
        const { sourcePath, destDir } = req
        if (!existsSync(sourcePath)) {
          return { success: false, error: 'Source not found' }
        }

        const ticket = ipcSecurity.capture(event)
        const destination = canonicalPath(destDir)
        const destPath = await copyIntoDirectory(sourcePath, destDir, true, {
          prepare: () => revalidateRequest(event),
          path: (path) => {
            ipcSecurity.current(ticket)
            fileAuthority.check(
              event.sender.id,
              path,
              pathContains(destination, canonicalPath(path)) ? 'write' : 'read',
              true
            )
          }
        })
        await emitAddedFileOperationChange(
          event.sender.id,
          watchService.getRootPath(event.sender.id),
          destPath
        )

        if (statSync(destPath).isDirectory()) {
          const workspace = windowWorkspaceContexts.get(event.sender.id)
          if (workspace)
            for (const [ownerId, root] of windowWorkspaceContexts) {
              if (root === workspace)
                sendToWebContents(ownerId, IPC_CHANNELS.DB_REGISTRY_CHANGED, {
                  workspacePath: workspace
                })
            }
        }
        return { success: true, destPath }
      } catch (err) {
        console.error('[IPC] file copy error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to copy'
        }
      }
    }
  )

  // IPC Handler: Import external file (preserves original name, conflict → "name 2.ext")
  ipcMain.handle(
    IPC_CHANNELS.FILE_IMPORT,
    async (event, req: ImportFileRequest): Promise<ImportFileResult> => {
      try {
        const { sourcePath, destDir } = req

        // Validate destination is inside the current workspace
        const workspacePath = windowWorkspaceContexts.get(event.sender.id)
        if (!workspacePath || !isPathWithinWorkspace(workspacePath, destDir)) {
          return { success: false, error: 'Destination is outside the current workspace' }
        }

        if (!existsSync(sourcePath)) {
          return { success: false, error: 'Source not found' }
        }

        const ticket = ipcSecurity.capture(event)
        const destination = canonicalPath(destDir)
        const destPath = await copyIntoDirectory(sourcePath, destDir, false, {
          prepare: () => revalidateRequest(event),
          path: (path) => {
            ipcSecurity.current(ticket)
            fileAuthority.check(
              event.sender.id,
              path,
              pathContains(destination, canonicalPath(path)) ? 'write' : 'source',
              true
            )
          }
        })
        await emitAddedFileOperationChange(event.sender.id, workspacePath, destPath)

        if (statSync(destPath).isDirectory()) {
          const workspace = windowWorkspaceContexts.get(event.sender.id)
          if (workspace)
            for (const [ownerId, root] of windowWorkspaceContexts) {
              if (root === workspace)
                sendToWebContents(ownerId, IPC_CHANNELS.DB_REGISTRY_CHANGED, {
                  workspacePath: workspace
                })
            }
        }
        return { success: true, destPath }
      } catch (err) {
        console.error('[IPC] file import error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to import file'
        }
      }
    }
  )

  // IPC Handler: Create new file
  ipcMain.handle(
    IPC_CHANNELS.FILE_CREATE,
    async (event, req: CreateFileRequest): Promise<CreateFileResult> => {
      if (!watchService.checkRootAvailable(event.sender.id))
        return { success: false, error: 'Workspace folder not found' }
      try {
        const { filePath } = req
        if (existsSync(filePath)) {
          return { success: false, error: 'File already exists' }
        }
        await writeFile(filePath, '', 'utf-8')
        await emitAddedFileOperationChange(
          event.sender.id,
          watchService.getRootPath(event.sender.id),
          filePath
        )
        return { success: true }
      } catch (err) {
        console.error('[IPC] file create error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to create file'
        }
      }
    }
  )

  // IPC Handler: Create new folder
  ipcMain.handle(
    IPC_CHANNELS.FOLDER_CREATE,
    async (event, req: CreateFolderRequest): Promise<CreateFolderResult> => {
      if (!watchService.checkRootAvailable(event.sender.id))
        return { success: false, error: 'Workspace folder not found' }
      try {
        const { folderPath } = req
        if (existsSync(folderPath)) {
          return { success: false, error: 'Folder already exists' }
        }
        await mkdir(folderPath, { recursive: false })
        await emitAddedFileOperationChange(
          event.sender.id,
          watchService.getRootPath(event.sender.id),
          folderPath
        )
        return { success: true }
      } catch (err) {
        console.error('[IPC] folder create error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to create folder'
        }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.EDITOR_OPEN_IMAGE_DIALOG,
    async (event, req: OpenEditorImageDialogRequest): Promise<OpenEditorImageDialogResult> => {
      try {
        const dialogOptions: OpenDialogOptions = {
          defaultPath: req.defaultPath,
          properties: ['openFile', 'multiSelections'],
          filters: [
            {
              name: req.kind === 'video' ? 'Videos' : 'Images',
              extensions: (req.kind === 'video'
                ? NOTE_VIDEO_EXTENSIONS
                : NOTE_IMAGE_EXTENSIONS
              ).map((extension) => extension.slice(1))
            }
          ]
        }
        const result = await dialog.showOpenDialog(dialogOptions)

        if (result.canceled || result.filePaths.length === 0) {
          return { success: false, error: 'cancelled', cancelled: true }
        }

        await revalidateRequest(event)
        for (const path of result.filePaths) fileAuthority.approveSource(event.sender.id, path)
        return { success: true, filePaths: result.filePaths }
      } catch (err) {
        console.error('[IPC] editor open image dialog error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to open media dialog'
        }
      }
    }
  )

  ipcMain.on(IPC_CHANNELS.UI_RESTORE_CSV_VIEW, (event) => {
    event.returnValue = legacyCsvViews
  })
  ipcMain.on(IPC_CHANNELS.NATIVE_REGISTER_FILE, (event, path: unknown) => {
    if (typeof path !== 'string') {
      event.returnValue = { success: false }
      return
    }
    try {
      event.returnValue = {
        success: true,
        path: fileAuthority.approveSource(event.sender.id, path)
      }
    } catch {
      event.returnValue = { success: false }
    }
  })
  ipcMain.on(IPC_CHANNELS.NATIVE_PASTE, (event) => {
    filePolicy.nativePaste(event.sender.id)
    for (const path of readClipboardFilePathsSnapshot()) {
      try {
        fileAuthority.approveSource(event.sender.id, path)
      } catch {
        /* Protected sources grant nothing. */
      }
    }
    event.returnValue = true
  })

  ipcMain.on(IPC_CHANNELS.EDITOR_READ_CLIPBOARD_SOURCES, (event) => {
    const result = readClipboardImportSources(event.sender.id)
    if (result.success)
      for (const source of result.sources) {
        if (source.kind === 'file') {
          try {
            fileAuthority.check(event.sender.id, source.filePath, 'source')
          } catch {
            event.returnValue = { success: false, error: 'This clipboard source is protected' }
            return
          }
        }
      }
    event.returnValue = result
  })

  // IPC Handler: Read file paths from system clipboard (for Finder copy-paste)
  ipcMain.handle(
    IPC_CHANNELS.CLIPBOARD_READ_FILE_PATHS,
    async (event): Promise<ReadClipboardFilePathsResult> => {
      try {
        const filePaths = readClipboardFilePathsSnapshot((path) => {
          try {
            fileAuthority.check(event.sender.id, path, 'source')
            return true
          } catch {
            return false
          }
        })
        return { success: true, filePaths }
      } catch (err) {
        console.error('[IPC] clipboard read file paths error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to read clipboard'
        }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.EDITOR_IMPORT_NOTE_IMAGES,
    async (event, req: ImportNoteImagesRequest): Promise<ImportNoteImagesResult> => {
      try {
        const ticket = ipcSecurity.capture(event)
        const noteDir = dirname(req.notePath)
        if (!existsSync(noteDir)) {
          return { success: false, error: 'Target note directory does not exist' }
        }

        if (existsSync(req.notePath)) {
          const noteStat = await stat(req.notePath)
          if (!noteStat.isFile()) {
            return { success: false, error: 'Target note path is not a file' }
          }
        }

        const { imported, errors } = await importNoteImages(req, (path, mode) => {
          ipcSecurity.current(ticket)
          fileAuthority.check(event.sender.id, path, mode)
        })
        return { success: true, imported, errors }
      } catch (err) {
        console.error('[IPC] editor import note images error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to import note images'
        }
      }
    }
  )

  // IPC Handler: Get app settings
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET_APP_SETTINGS, (): GetAppSettingsResult => {
    try {
      const settings = store.get('appSettings', DEFAULT_APP_SETTINGS)
      return { success: true, settings }
    } catch (err) {
      console.error('[IPC] get app settings error:', err)
      return { success: false, error: 'Failed to retrieve app settings' }
    }
  })

  // IPC Handler: Set app settings
  ipcMain.handle(
    IPC_CHANNELS.SETTINGS_SET_APP_SETTINGS,
    (_, settings: Partial<AppSettingsData>): SetAppSettingsResult => {
      try {
        const current = store.get('appSettings', DEFAULT_APP_SETTINGS)
        const updated = { ...current, ...settings }
        store.set('appSettings', updated)
        return { success: true }
      } catch (err) {
        console.error('[IPC] set app settings error:', err)
        return { success: false, error: 'Failed to save app settings' }
      }
    }
  )

  // IPC Handler: Get workspace folders
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET_WORKSPACE_FOLDERS, (): GetWorkspaceFoldersResult => {
    try {
      const folders = store.get('workspaceFolders', [])
      return { success: true, folders }
    } catch (err) {
      console.error('[IPC] get workspace folders error:', err)
      return { success: false, error: 'Failed to retrieve workspace folders' }
    }
  })

  // IPC Handler: Add workspace folder
  ipcMain.handle(
    IPC_CHANNELS.SETTINGS_ADD_WORKSPACE_FOLDER,
    (_, req: AddWorkspaceFolderRequest): AddWorkspaceFolderResult => {
      try {
        const folders = store.get('workspaceFolders', [])
        if (!folders.includes(req.folderPath)) {
          folders.push(req.folderPath)
          store.set('workspaceFolders', folders)
        }
        return { success: true }
      } catch (err) {
        console.error('[IPC] add workspace folder error:', err)
        return { success: false, error: 'Failed to add workspace folder' }
      }
    }
  )

  // IPC Handler: Remove workspace folder
  ipcMain.handle(
    IPC_CHANNELS.SETTINGS_REMOVE_WORKSPACE_FOLDER,
    (_, req: RemoveWorkspaceFolderRequest): RemoveWorkspaceFolderResult => {
      try {
        const folders = store.get('workspaceFolders', [])
        const updated = folders.filter((f) => f !== req.folderPath)
        store.set('workspaceFolders', updated)
        return { success: true }
      } catch (err) {
        console.error('[IPC] remove workspace folder error:', err)
        return { success: false, error: 'Failed to remove workspace folder' }
      }
    }
  )

  // ========================================
  // .maek Workspace Management IPC Handlers
  // ========================================

  // IPC Handler: Initialize .maek folder
  ipcMain.handle(
    IPC_CHANNELS.MAEK_INIT,
    async (_, req: MaekInitRequest): Promise<MaekInitResult> => {
      try {
        const { workspacePath } = req
        if (!existsSync(workspacePath)) {
          return { success: false, error: 'Workspace path does not exist' }
        }
        const { config, created } = await initMaek(workspacePath)
        return { success: true, config, created }
      } catch (err) {
        console.error('[IPC] maek init error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to initialize .maek folder'
        }
      }
    }
  )

  // IPC Handler: Get all registered workspaces
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_GET_ALL, (): GetWorkspacesResult => {
    try {
      const validWorkspaces = getValidRegisteredWorkspaces()
      return { success: true, workspaces: validWorkspaces }
    } catch (err) {
      console.error('[IPC] get workspaces error:', err)
      return { success: false, error: 'Failed to retrieve workspaces' }
    }
  })

  // IPC Handler: Register a workspace
  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_REGISTER,
    (_, req: RegisterWorkspaceRequest): RegisterWorkspaceResult => {
      try {
        const workspaces = getValidRegisteredWorkspaces()
        const normalizedWorkspace = {
          ...req.workspace,
          name: getWorkspaceDisplayName(req.workspace.path)
        }
        const existing = workspaces.find((w) => w.path === normalizedWorkspace.path)
        if (!existing) {
          workspaces.push(normalizedWorkspace)
          store.set('maekWorkspaces', workspaces)
        }
        rebuildDockMenu()
        return { success: true }
      } catch (err) {
        console.error('[IPC] register workspace error:', err)
        return { success: false, error: 'Failed to register workspace' }
      }
    }
  )

  // IPC Handler: Unregister a workspace
  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_UNREGISTER,
    (_, req: UnregisterWorkspaceRequest): UnregisterWorkspaceResult => {
      try {
        const workspaces = store.get('maekWorkspaces', [])
        const updated = workspaces.filter((w) => w.path !== req.path)
        store.set('maekWorkspaces', updated)
        rebuildDockMenu()
        return { success: true }
      } catch (err) {
        console.error('[IPC] unregister workspace error:', err)
        return { success: false, error: 'Failed to unregister workspace' }
      }
    }
  )

  // ========================================
  // Tab Session Persistence IPC Handlers
  // ========================================

  // IPC Handler: Save tab session to .maek/tabs.json
  ipcMain.handle(
    IPC_CHANNELS.TABS_SAVE_SESSION,
    async (
      event,
      req: { workspacePath: string; session: TabSession }
    ): Promise<SaveTabSessionResult> => {
      try {
        // Ownership check: only the owner window for this workspace may write.
        // Followers may attempt a save during workspace switch; reject silently.
        const owner = tabSessionOwners.get(req.workspacePath)
        if (owner !== event.sender.id) {
          return { success: false, error: 'not tab session owner' }
        }
        await saveTabSession(req.workspacePath, req.session)
        return { success: true }
      } catch (err) {
        console.error('[IPC] save tab session error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to save tab session'
        }
      }
    }
  )

  // IPC Handler: Load tab session from .maek/tabs.json
  ipcMain.handle(
    IPC_CHANNELS.TABS_LOAD_SESSION,
    async (_, req: { workspacePath: string }): Promise<LoadTabSessionResult> => {
      try {
        const session = await loadTabSession(req.workspacePath)
        if (!session) {
          return { success: false, error: 'No tab session found' }
        }
        return { success: true, session }
      } catch (err) {
        console.error('[IPC] load tab session error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to load tab session'
        }
      }
    }
  )

  // IPC Handler: Save recent files to .maek/recentFiles.json
  ipcMain.handle(
    IPC_CHANNELS.RECENT_FILES_SAVE,
    async (
      _,
      req: { workspacePath: string; data: RecentFilesData }
    ): Promise<SaveRecentFilesResult> => {
      try {
        await saveRecentFiles(req.workspacePath, req.data)
        return { success: true }
      } catch (err) {
        console.error('[IPC] save recent files error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to save recent files'
        }
      }
    }
  )

  // IPC Handler: Merge recent-file operations into .maek/recentFiles.json
  ipcMain.handle(
    IPC_CHANNELS.RECENT_FILES_APPLY,
    async (
      _,
      req: { workspacePath: string; ops: RecentFileOp[] }
    ): Promise<ApplyRecentFilesResult> => {
      try {
        return { success: true, data: await applyRecentFilesOps(req.workspacePath, req.ops) }
      } catch (err) {
        console.error('[IPC] apply recent files error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to update recent files'
        }
      }
    }
  )

  // IPC Handlers: per-note editor UI state (.maek/editor-state.json)
  ipcMain.handle(
    IPC_CHANNELS.EDITOR_STATE_LOAD,
    async (_, req: { workspacePath: string }): Promise<EditorStateData | null> => {
      try {
        return await loadEditorState(req.workspacePath)
      } catch (err) {
        console.error('[IPC] load editor state error:', err)
        return null
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.EDITOR_STATE_PATCH,
    async (
      event,
      req: { workspacePath: string; patch: CollapsedHeadingsPatch }
    ): Promise<{ success: true } | { success: false; error: string }> => {
      try {
        await patchEditorState(req.workspacePath, req.patch)
        // Other windows on the same workspace update their copy; their open
        // editors keep their own folds until the note is reopened.
        for (const [windowId, workspacePath] of windowWorkspaceContexts.entries()) {
          if (windowId === event.sender.id || workspacePath !== req.workspacePath) continue
          const target = webContents.fromId(windowId)
          if (target && !target.isDestroyed()) {
            target.send(IPC_CHANNELS.EDITOR_STATE_CHANGED, {
              workspacePath: req.workspacePath,
              patch: req.patch
            })
          }
        }
        return { success: true }
      } catch (err) {
        console.error('[IPC] patch editor state error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to save editor state'
        }
      }
    }
  )

  // IPC Handler: Load recent files from .maek/recentFiles.json
  ipcMain.handle(
    IPC_CHANNELS.RECENT_FILES_LOAD,
    async (_, req: { workspacePath: string }): Promise<LoadRecentFilesResult> => {
      try {
        const data = await loadRecentFiles(req.workspacePath)
        if (!data) {
          return { success: false, error: 'No recent files found' }
        }
        return { success: true, data }
      } catch (err) {
        console.error('[IPC] load recent files error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to load recent files'
        }
      }
    }
  )

  // IPC Handler: Save folder appearance to .maek/folder-appearance.json
  ipcMain.handle(
    IPC_CHANNELS.FOLDER_APPEARANCE_SAVE,
    async (
      _,
      req: { workspacePath: string; data: FolderAppearanceData }
    ): Promise<SaveFolderAppearanceResult> => {
      try {
        await saveFolderAppearance(req.workspacePath, req.data)
        return { success: true }
      } catch (err) {
        console.error('[IPC] save folder appearance error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to save folder appearance'
        }
      }
    }
  )

  // IPC Handler: Load folder appearance from .maek/folder-appearance.json
  ipcMain.handle(
    IPC_CHANNELS.FOLDER_APPEARANCE_LOAD,
    async (_, req: { workspacePath: string }): Promise<LoadFolderAppearanceResult> => {
      try {
        const data = await loadFolderAppearance(req.workspacePath)
        if (!data) {
          return { success: false, error: 'No folder appearance found' }
        }
        return { success: true, data }
      } catch (err) {
        console.error('[IPC] load folder appearance error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to load folder appearance'
        }
      }
    }
  )

  // IPC Handler: Save sidebar favorites to .maek/favorites.json
  ipcMain.handle(
    IPC_CHANNELS.FAVORITES_SAVE,
    async (
      _,
      req: { workspacePath: string; data: FavoritesData }
    ): Promise<SaveFavoritesResult> => {
      try {
        await saveFavorites(req.workspacePath, req.data)
        return { success: true }
      } catch (err) {
        console.error('[IPC] save favorites error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to save favorites'
        }
      }
    }
  )

  // IPC Handler: Load sidebar favorites from .maek/favorites.json
  ipcMain.handle(
    IPC_CHANNELS.FAVORITES_LOAD,
    async (_, req: { workspacePath: string }): Promise<LoadFavoritesResult> => {
      try {
        const data = await loadFavorites(req.workspacePath)
        if (!data) return { success: false, error: 'No favorites found' }
        return { success: true, data }
      } catch (err) {
        console.error('[IPC] load favorites error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to load favorites'
        }
      }
    }
  )

  // IPC Handler: Get app version
  ipcMain.handle(IPC_CHANNELS.GET_APP_VERSION, (): string => {
    return app.getVersion()
  })

  // IPC Handler: Get persisted update state
  ipcMain.handle(IPC_CHANNELS.UPDATE_STATE_GET, (): GetUpdateStateResult => {
    try {
      return { success: true, state: getUpdateState() }
    } catch (err) {
      console.error('[IPC] get update state error:', err)
      return { success: false, error: 'Failed to retrieve update state' }
    }
  })

  // IPC Handler: Patch persisted update state
  ipcMain.handle(
    IPC_CHANNELS.UPDATE_STATE_SET,
    (_event, req: SetUpdateStateRequest): SetUpdateStateResult => {
      try {
        const updated = patchUpdateState(req.patch ?? {})
        return { success: true, state: updated }
      } catch (err) {
        console.error('[IPC] set update state error:', err)
        return { success: false, error: 'Failed to save update state' }
      }
    }
  )

  // IPC Handler: Install downloaded update immediately
  ipcMain.handle(IPC_CHANNELS.UPDATE_INSTALL_NOW, (): InstallUpdateNowResult => {
    const result = installUpdateNow(() =>
      cleanupRuntimeForQuit({ forceKillWatchers: true, reason: 'install-update-now' })
    )
    if (!result.success) {
      patchUpdateState({
        status: 'error',
        lastError: result.error,
        bannerVisible: true
      })
    }
    return result
  })

  // IPC Handler: Manual update check
  ipcMain.handle(IPC_CHANNELS.UPDATE_CHECK, async (): Promise<CheckForUpdatesResult> => {
    const checkedAt = Date.now()
    patchUpdateState({
      status: 'checking',
      lastCheckedAt: checkedAt,
      lastError: null,
      bannerVisible: true
    })

    const result = await checkForUpdates()
    if (result.status === 'available') {
      patchUpdateState({
        status: 'available',
        targetVersion: result.version,
        lastCheckedAt: checkedAt,
        lastError: null,
        bannerVisible: true
      })
    } else if (result.status === 'not-available') {
      patchUpdateState({
        status: 'up-to-date',
        targetVersion: null,
        userDecision: 'none',
        lastCheckedAt: checkedAt,
        lastError: null,
        bannerVisible: false
      })
    } else {
      patchUpdateState({
        status: 'error',
        lastCheckedAt: checkedAt,
        lastError: result.error,
        bannerVisible: true
      })
    }
    return result
  })

  registerDatabaseHandlers(ipcMain)
  registerBacklinkHandlers(ipcMain)
  registerAgentSkillHandlers(ipcMain)
  registerCsvHandlers(ipcMain)

  // IPC Handler: Onboarding seen flag
  ipcMain.handle(IPC_CHANNELS.ONBOARDING_GET_SEEN, (): GetOnboardingSeenResult => {
    try {
      return { success: true, seen: store.get('hasSeenOnboarding', false) }
    } catch (err) {
      console.error('[IPC] get onboarding seen error:', err)
      return { success: false, error: 'Failed to read onboarding state' }
    }
  })

  ipcMain.handle(IPC_CHANNELS.ONBOARDING_SET_SEEN, (): SetOnboardingSeenResult => {
    try {
      store.set('hasSeenOnboarding', true)
      return { success: true }
    } catch (err) {
      console.error('[IPC] set onboarding seen error:', err)
      return { success: false, error: 'Failed to save onboarding state' }
    }
  })

  // Diagnostics: renderer error/rejection, boundary, async-load, document-opened.
  ipcMain.handle(IPC_CHANNELS.XLSX_READ_PREVIEW, (event, request: XlsxPreviewRequest) => {
    const ticket = ipcSecurity.capture(event)
    return xlsxPreviewSupervisor.read(event.sender.id, request, () => {
      ipcSecurity.current(ticket)
      fileAuthority.check(event.sender.id, request.filePath)
    })
  })
  ipcMain.handle(IPC_CHANNELS.XLSX_CANCEL_PREVIEW, (event, requestId: string) => {
    xlsxPreviewSupervisor.cancel(event.sender.id, requestId)
  })

  // The logger redacts and rate-limits; this handler never throws back.
  ipcMain.on(IPC_CHANNELS.DIAGNOSTICS_RECORD, (event, request: DiagnosticsRecordRequest) => {
    try {
      const windowId = event.sender.id
      if (request.category === 'document-opened') {
        lastDocumentByWindow.set(windowId, {
          format: typeof request.format === 'string' ? request.format.slice(0, 32) : null,
          byteCount:
            typeof request.byteCount === 'number' &&
            Number.isFinite(request.byteCount) &&
            request.byteCount >= 0
              ? request.byteCount
              : null
        })
      }
      logDiagnostic({
        ...request,
        windowId,
        ...(request.category === 'external-sync' ? watchService.getDiagnosticContext(windowId) : {})
      })
    } catch {
      // Never let a diagnostics record disrupt the renderer.
    }
  })

  // Utility/GPU/other child-process termination is an app-level signal.
  app.on('child-process-gone', (_event, details) => {
    logDiagnostic({
      category: 'child-process-gone',
      processType: details.type,
      serviceName: details.serviceName,
      reason: details.reason,
      exitCode: details.exitCode
    })
  })

  legacyCsvViews = await migrateLegacyCsvViews(
    app.getPath('userData'),
    join(__dirname, '../renderer')
  )
  const mainWindow = createWindow()
  startingUi = false
  rebuildDockMenu()

  // Initialize auto-updater (production only)
  initAutoUpdater(mainWindow, {
    onUpdateDownloading: () => {
      patchUpdateState({
        status: 'downloading',
        lastCheckedAt: Date.now(),
        lastError: null,
        bannerVisible: true
      })
    },
    onUpdateAvailable: (version) => {
      patchUpdateState({
        status: 'available',
        targetVersion: version,
        lastCheckedAt: Date.now(),
        lastError: null,
        bannerVisible: true
      })
    },
    onUpdateDownloaded: (version) => {
      patchUpdateState({
        status: 'downloaded',
        targetVersion: version,
        lastError: null,
        bannerVisible: true
      })
    },
    onUpdateNotAvailable: () => {
      patchUpdateState({
        status: 'up-to-date',
        targetVersion: null,
        userDecision: 'none',
        lastCheckedAt: Date.now(),
        lastError: null,
        bannerVisible: false
      })
    },
    onError: (message) => {
      patchUpdateState({
        status: 'error',
        lastCheckedAt: Date.now(),
        lastError: message,
        bannerVisible: true
      })
    }
  })

  app.on('before-quit', () => {
    quitting = true
    xlsxPreviewSupervisor.shutdown()
    browserPages.closeAll()
    cleanupRuntimeForQuit({ forceKillWatchers: true, reason: 'before-quit' })
  })

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (startingUi) return
  cleanupRuntimeForQuit()

  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.

// `window.api`: everything the renderer can ask the main process for. Each method sends one request
// from src/shared/constants.ts, answered in src/main/ipc/. Its type is taken from this file.

import { ipcRenderer, webUtils } from 'electron'
import type { IpcRendererEvent } from 'electron'
import { IPC_CHANNELS } from '../shared/constants'
import type {
  AddWorkspaceFolderResult,
  AppSettingsData,
  ApplyRecentFilesResult,
  BacklinksChangedEvent,
  BacklinksGetResult,
  BacklinksRebuildResult,
  BacklinksStatusEvent,
  CheckForUpdatesResult,
  CopyFileResult,
  CreateFileResult,
  CreateFolderResult,
  CreateInitialWorkspaceRequest,
  CreateInitialWorkspaceResult,
  CsvWriteRequest,
  CsvWriteResult,
  CustomPageActionResult,
  CustomPageGrantEvent,
  CustomPageOpenFileEvent,
  CustomPagePermissionEvent,
  CustomPageStateResult,
  DatabaseAddRowResult,
  DatabaseApplyKanbanDropRequest,
  DatabaseApplyKanbanDropResult,
  DatabaseColumnSchema,
  DatabaseCreateResult,
  DatabaseCreateViewResult,
  DatabaseCustomViewType,
  DatabaseDeleteResult,
  DatabaseDeleteRowResult,
  DatabaseDeleteViewResult,
  DatabaseGetAllResult,
  DatabaseGetRowsResult,
  DatabaseInsertRowResult,
  DatabaseRenameResult,
  DatabaseRenameRowResult,
  DatabaseReorderRowsResult,
  DatabaseSetActiveViewResult,
  DatabaseSyncProgressEvent,
  DatabaseSyncResult,
  DatabaseUpdateCellResult,
  DatabaseUpdateSchemaResult,
  DatabaseUpdateViewResult,
  DatabaseUpdateViewTypeResult,
  DatabaseViewConfigByType,
  DatabaseViewType,
  DeleteFileResult,
  DiagnosticsRecordRequest,
  ExplorerSettings,
  FavoritesData,
  FileChangeList,
  FileDiskStat,
  FolderAppearanceData,
  GetAgentSkillPromptResult,
  GetAgentSkillSourceResult,
  GetAgentSkillsStatusResult,
  GetAppSettingsResult,
  GetExplorerSettingsResult,
  GetFileViewKindResult,
  GetOnboardingSeenResult,
  GetTabSessionRoleResult,
  GetUpdateStateResult,
  GetWindowLaunchContextResult,
  GetWorkspaceBootstrapStateResult,
  GetWorkspaceFoldersResult,
  GetWorkspacesResult,
  ImportFileResult,
  ImportNoteImagesRequest,
  ImportNoteImagesResult,
  InstallAgentSkillRequest,
  InstallAgentSkillResult,
  InstallUpdateNowResult,
  LastWorkspaceResult,
  ListHiddenEntriesResult,
  LoadFavoritesResult,
  LoadFolderAppearanceResult,
  LoadRecentFilesResult,
  LoadTabSessionResult,
  MaekInitResult,
  MaekWorkspace,
  MoveFileResult,
  OpenBrowserPageResult,
  OpenDirectoryResult,
  OpenEditorImageDialogRequest,
  OpenEditorImageDialogResult,
  OpenExternalUrlResult,
  OpenFileInDefaultAppResult,
  OpenInNewWindowResult,
  OpenMediaStreamResult,
  OpenPathInNewWindowRequest,
  OpenWorkspaceInNewWindowRequest,
  OpenWorkspacePathResult,
  PathsExistOptions,
  PickDirectoryRequest,
  PickDirectoryResult,
  PreviewFormat,
  ReadClipboardFilePathsResult,
  ReadEditorClipboardSourcesResult,
  ReadFileResult,
  ReadPreviewSourceResult,
  RecentFilesData,
  ReconcileDirectoriesRequest,
  ReconcileDirectoriesResult,
  RegisterWorkspaceResult,
  RemoveWorkspaceFolderResult,
  RescanDirectoryResult,
  RescanWorkspaceResult,
  RestoreSnapshotResult,
  RevealAgentSkillRequest,
  RevealAgentSkillResult,
  RevealFileResult,
  SaveFavoritesResult,
  SaveFolderAppearanceResult,
  SaveRecentFilesResult,
  SaveTabSessionResult,
  ScanFolderResult,
  SetAppSettingsResult,
  SetExplorerSettingsResult,
  SetOnboardingSeenResult,
  SetPinchZoomEnabledRequest,
  SetUpdateStateRequest,
  SetUpdateStateResult,
  SetWindowWorkspaceContextRequest,
  StopWatchingRequest,
  TabSession,
  TabSessionRoleChangedPayload,
  UndoValidationResult,
  UninstallAgentSkillRequest,
  UninstallAgentSkillResult,
  UnregisterWorkspaceResult,
  UpdateEventPayload,
  UpdateStateChangedPayload,
  ViewTypeConfig,
  WatchScope,
  WatchStatusEvent,
  WorkspaceScanProgressEvent,
  WriteFileOptions,
  WriteFileResult
} from '../shared/types'
import type {
  CollapsedHeadingsPatch,
  EditorStateData,
  RecentFileOp
} from '../shared/workspaceMetadata'
import type { XlsxPreviewRequest, XlsxPreviewResult } from '../shared/xlsxPreview'

/** Subscribe to an event from the main process. The returned function unsubscribes. */
const on =
  <T>(channel: string) =>
  (callback: (payload: T) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, payload: T): void => callback(payload)
    ipcRenderer.on(channel, handler)
    return () => {
      ipcRenderer.removeListener(channel, handler)
    }
  }

export const api = {
  /**
   * Opens a native directory picker dialog and scans the selected folder
   */
  openDirectory: (): Promise<OpenDirectoryResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.OPEN_DIRECTORY),

  /**
   * Opens a native directory picker dialog without scanning or persisting the result
   */
  pickDirectory: (req: PickDirectoryRequest): Promise<PickDirectoryResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.PICK_DIRECTORY, req),

  /**
   * Gets the last opened workspace path from session storage
   */
  getLastWorkspace: (): Promise<LastWorkspaceResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSION_GET_LAST_WORKSPACE),

  /**
   * Gets the launch context for the current window.
   */
  getWindowLaunchContext: (): Promise<GetWindowLaunchContextResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.WINDOW_GET_LAUNCH_CONTEXT),

  /**
   * Saves the current workspace path to session storage
   */
  setLastWorkspace: (path: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSION_SET_LAST_WORKSPACE, path),

  /**
   * Updates the main process with the workspace currently displayed in this window.
   */
  setWindowWorkspaceContext: (req: SetWindowWorkspaceContextRequest): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.WINDOW_SET_WORKSPACE_CONTEXT, req),

  /**
   * Enables or disables pinch gesture dispatch for the current window.
   */
  setPinchZoomEnabled: (req: SetPinchZoomEnabledRequest): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.WINDOW_SET_PINCH_ZOOM_ENABLED, req),

  /**
   * Opens the given workspace in a separate window.
   */
  openWorkspaceInNewWindow: (
    req: OpenWorkspaceInNewWindowRequest
  ): Promise<OpenInNewWindowResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.WINDOW_OPEN_WORKSPACE_IN_NEW_WINDOW, req),

  /**
   * Opens the given file or folder in a separate window scoped to the same workspace.
   */
  openPathInNewWindow: (req: OpenPathInNewWindowRequest): Promise<OpenInNewWindowResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.WINDOW_OPEN_PATH_IN_NEW_WINDOW, req),

  /**
   * Opens an external URL with the operating system's default app.
   */
  openExternalUrl: (url: string): Promise<OpenExternalUrlResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.WINDOW_OPEN_EXTERNAL_URL, { url }),

  /**
   * Opens a workspace by path directly (no dialog)
   */
  openWorkspacePath: (path: string, requestId?: string): Promise<OpenWorkspacePathResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_OPEN_PATH, { path, requestId }),

  /**
   * Aborts the scan of an in-flight `openWorkspacePath` call. The call then
   * resolves with `{ success: false, cancelled: true }`.
   */
  cancelWorkspaceOpen: (requestId: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_CANCEL_OPEN, { requestId }),

  onDatabaseSyncProgress: on<DatabaseSyncProgressEvent>(IPC_CHANNELS.DATABASE_SYNC_PROGRESS),

  /** Entries found so far by an `openWorkspacePath` scan (about every 250 ms). */
  onWorkspaceScanProgress: on<WorkspaceScanProgressEvent>(IPC_CHANNELS.WORKSPACE_SCAN_PROGRESS),

  /** Reads the workspace's explorer settings (`.maek/explorer-settings.json`). */
  getExplorerSettings: (rootPath: string): Promise<GetExplorerSettingsResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPLORER_GET_SETTINGS, { rootPath }),

  /** Lists dot-prefixed files and folders in the workspace for the settings page. */
  listHiddenEntries: (rootPath: string): Promise<ListHiddenEntriesResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPLORER_LIST_HIDDEN, { rootPath }),

  /** Saves explorer settings and applies them to this workspace's watchers. */
  setExplorerSettings: (
    rootPath: string,
    settings: ExplorerSettings
  ): Promise<SetExplorerSettingsResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPLORER_SET_SETTINGS, { rootPath, settings }),

  /**
   * Returns whether first-workspace setup must be shown
   */
  getWorkspaceBootstrapState: (): Promise<GetWorkspaceBootstrapStateResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_GET_BOOTSTRAP_STATE),

  /**
   * Creates and opens the initial workspace under the chosen parent path
   */
  createInitialWorkspace: (
    req: CreateInitialWorkspaceRequest
  ): Promise<CreateInitialWorkspaceResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_CREATE_INITIAL, req),

  /**
   * Start watching a directory for file changes
   */
  startWatching: (rootPath: string): Promise<{ success: boolean }> =>
    ipcRenderer.invoke(IPC_CHANNELS.WATCH_START, rootPath),

  /** Update focused watcher paths for reduced large-workspace watching. */
  updateWatchScope: (scope: WatchScope): Promise<{ success: boolean }> =>
    ipcRenderer.invoke(IPC_CHANNELS.WATCH_UPDATE_SCOPE, scope),

  /**
   * Stop watching the current directory
   */
  stopWatching: (req: StopWatchingRequest = {}): Promise<{ success: boolean }> =>
    ipcRenderer.invoke(IPC_CHANNELS.WATCH_STOP, req),

  /**
   * Rescan a single directory (one level deep) to recover missing tree
   * branches when chokidar drops events. Idempotent on the renderer side.
   */
  rescanDirectory: (absPath: string, rootPath: string): Promise<RescanDirectoryResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FS_RESCAN_DIRECTORY, { absPath, rootPath }),

  /** Reads one folder's whole subtree (loads a folder kept unread until opened). */
  scanFolder: (absPath: string, rootPath: string): Promise<ScanFolderResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FS_SCAN_FOLDER, { absPath, rootPath }),

  /**
   * Full rescan of the active workspace (manual refresh button).
   */
  rescanWorkspace: (): Promise<RescanWorkspaceResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FS_RESCAN_WORKSPACE),

  /**
   * Compare visible folders with disk; returns the missing adds/deletes.
   */
  reconcileDirectories: (req: ReconcileDirectoriesRequest): Promise<ReconcileDirectoriesResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FS_RECONCILE_DIRECTORIES, req),

  /** Metadata for visible-tab drift checks, inside the workspace. */
  statBatch: (paths: string[]): Promise<Array<FileDiskStat | null>> =>
    ipcRenderer.invoke(IPC_CHANNELS.FS_STAT_BATCH, paths),

  /**
   * Existence check for a batch of paths (inside the workspace). `exact`
   * (default) confirms an external delete before orphaning a tab; `openable`
   * tells whether a note link can be opened.
   */
  pathsExist: (paths: string[], options?: PathsExistOptions): Promise<boolean[]> =>
    ipcRenderer.invoke(IPC_CHANNELS.FS_PATHS_EXIST, paths, options),

  /**
   * Subscribe to watcher health (restart recovered / gave up).
   */
  onWatchStatus: on<WatchStatusEvent>(IPC_CHANNELS.WATCH_STATUS),

  /**
   * Subscribe to file change events
   */
  onFileChanges: on<FileChangeList>(IPC_CHANNELS.FILE_CHANGES),

  /**
   * Subscribe to file content change events (external modifications)
   */
  onFileContentChanged: on<string>(IPC_CHANNELS.FILE_CONTENT_CHANGED),

  /**
   * Move a file or folder to a new location
   */
  moveFile: (sourcePath: string, destPath: string): Promise<MoveFileResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_MOVE, { sourcePath, destPath }),

  /**
   * Read a file with markdown capability detection
   */
  readFile: (filePath: string): Promise<ReadFileResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_READ, { filePath }),

  /**
   * Resolves which view kind should be used when opening a file.
   */
  getFileViewKind: (filePath: string): Promise<GetFileViewKindResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_GET_VIEW_KIND, { filePath }),

  /**
   * Opens a video for playback as a `maek-media:` URL that serves byte ranges.
   * Close the returned token when the player goes away.
   */
  openMediaStream: (filePath: string): Promise<OpenMediaStreamResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.MEDIA_OPEN_STREAM, { filePath }),
  closeMediaStream: (token: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.MEDIA_CLOSE_STREAM, token),

  /**
   * Reads the raw source bytes for a supported preview file.
   */
  readPreviewSource: (
    filePath: string,
    preferredFormat?: PreviewFormat
  ): Promise<ReadPreviewSourceResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_READ_PREVIEW_SOURCE, { filePath, preferredFormat }),

  readXlsxPreview: (request: XlsxPreviewRequest): Promise<XlsxPreviewResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.XLSX_READ_PREVIEW, request),
  cancelXlsxPreview: (requestId: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.XLSX_CANCEL_PREVIEW, requestId),

  /** Opens an HTML page in the browser, served from this computer until it is stopped. */
  openBrowserPage: (filePath: string): Promise<OpenBrowserPageResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.CUSTOM_PAGE_OPEN_BROWSER, { filePath }),
  stopBrowserPage: (mountId: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.CUSTOM_PAGE_STOP_BROWSER, { mountId }),

  /** Releases an HTML page mount when its preview closes or reloads. */
  customPageUnmount: (mountId: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.CUSTOM_PAGE_UNMOUNT, { mountId }),

  customPageState: (mountId: string): Promise<CustomPageStateResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.CUSTOM_PAGE_STATE, { mountId }),

  /** Answers a page's first save request. */
  customPageDecide: (requestId: string, allow: boolean): Promise<CustomPageActionResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.CUSTOM_PAGE_DECIDE, { requestId, allow }),

  /** Allows or locks saving for the page shown by a mount. */
  customPageSetGrant: (mountId: string, granted: boolean): Promise<CustomPageActionResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.CUSTOM_PAGE_SET_GRANT, { mountId, granted }),

  /** Whether an open page saved the current version of its own HTML file. */
  customPageIsSelfSave: (filePath: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC_CHANNELS.CUSTOM_PAGE_IS_SELF_SAVE, { filePath }),

  onCustomPagePermission: on<CustomPagePermissionEvent>(IPC_CHANNELS.CUSTOM_PAGE_PERMISSION),

  onCustomPageOpenFile: on<CustomPageOpenFileEvent>(IPC_CHANNELS.CUSTOM_PAGE_OPEN_FILE),

  onCustomPageGrant: on<CustomPageGrantEvent>(IPC_CHANNELS.CUSTOM_PAGE_GRANT),

  /**
   * Opens a file with the operating system's default application.
   */
  openFileInDefaultApp: (filePath: string): Promise<OpenFileInDefaultAppResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_OPEN_IN_DEFAULT_APP, { filePath }),

  writeCsv: (request: CsvWriteRequest): Promise<CsvWriteResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.CSV_WRITE, request),

  /**
   * Write content to a file (UTF-8). Pass `base` to refuse the write when the
   * file changed or disappeared since it was read (atomic replacement).
   */
  writeFile: (
    filePath: string,
    content: string,
    options: WriteFileOptions = {}
  ): Promise<WriteFileResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_WRITE, { filePath, content, ...options }),

  deleteFile: (
    filePath: string,
    captureUndo = false,
    options: { permanent?: boolean; requireUndo?: boolean } = {}
  ): Promise<DeleteFileResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_DELETE, {
      filePath,
      captureUndo,
      permanent: options.permanent,
      requireUndo: options.requireUndo
    }),
  restoreSnapshot: (token: string): Promise<RestoreSnapshotResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_RESTORE_SNAPSHOT, { token }),
  discardSnapshots: (tokens: string[]): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_DISCARD_SNAPSHOTS, { tokens }),
  validateFileUndo: (paths: string[], tokens: string[]): Promise<UndoValidationResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_VALIDATE_UNDO, { paths, tokens }),

  revealFile: (filePath: string): Promise<RevealFileResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_REVEAL, { filePath }),

  copyFile: (sourcePath: string, destDir: string): Promise<CopyFileResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_COPY, { sourcePath, destDir }),

  importFile: (sourcePath: string, destDir: string): Promise<ImportFileResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_IMPORT, { sourcePath, destDir }),

  readClipboardFilePaths: (): Promise<ReadClipboardFilePathsResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_READ_FILE_PATHS),

  createFile: (filePath: string): Promise<CreateFileResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_CREATE, { filePath }),

  createFolder: (folderPath: string): Promise<CreateFolderResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FOLDER_CREATE, { folderPath }),

  editorOpenImageDialog: (
    req: OpenEditorImageDialogRequest
  ): Promise<OpenEditorImageDialogResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.EDITOR_OPEN_IMAGE_DIALOG, req),

  editorReadClipboardSources: (): ReadEditorClipboardSourcesResult =>
    ipcRenderer.sendSync(IPC_CHANNELS.EDITOR_READ_CLIPBOARD_SOURCES),

  editorImportNoteImages: (req: ImportNoteImagesRequest): Promise<ImportNoteImagesResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.EDITOR_IMPORT_NOTE_IMAGES, req),

  // Settings - App Settings
  getAppSettings: (): Promise<GetAppSettingsResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET_APP_SETTINGS),

  setAppSettings: (settings: Partial<AppSettingsData>): Promise<SetAppSettingsResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_SET_APP_SETTINGS, settings),

  // Agent skills (bundled skill installer)
  getAgentSkillsStatus: (): Promise<GetAgentSkillsStatusResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.AGENT_SKILLS_GET_STATUS),

  installAgentSkill: (req: InstallAgentSkillRequest): Promise<InstallAgentSkillResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.AGENT_SKILLS_INSTALL, req),

  uninstallAgentSkill: (req: UninstallAgentSkillRequest): Promise<UninstallAgentSkillResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.AGENT_SKILLS_UNINSTALL, req),

  getAgentSkillPrompt: (skillId: string): Promise<GetAgentSkillPromptResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.AGENT_SKILLS_GET_PROMPT, skillId),

  getAgentSkillSource: (skillId: string): Promise<GetAgentSkillSourceResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.AGENT_SKILLS_GET_SOURCE, skillId),

  revealAgentSkill: (req: RevealAgentSkillRequest): Promise<RevealAgentSkillResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.AGENT_SKILLS_REVEAL, req),

  // Settings - Workspace Folders (legacy)
  getWorkspaceFolders: (): Promise<GetWorkspaceFoldersResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET_WORKSPACE_FOLDERS),

  addWorkspaceFolder: (folderPath: string): Promise<AddWorkspaceFolderResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_ADD_WORKSPACE_FOLDER, { folderPath }),

  removeWorkspaceFolder: (folderPath: string): Promise<RemoveWorkspaceFolderResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_REMOVE_WORKSPACE_FOLDER, { folderPath }),

  // .maek Workspace Management
  initMaek: (workspacePath: string): Promise<MaekInitResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.MAEK_INIT, { workspacePath }),

  getWorkspaces: (): Promise<GetWorkspacesResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_GET_ALL),

  registerWorkspace: (workspace: MaekWorkspace): Promise<RegisterWorkspaceResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_REGISTER, { workspace }),

  unregisterWorkspace: (path: string): Promise<UnregisterWorkspaceResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_UNREGISTER, { path }),

  // Tab session persistence
  saveTabSession: (workspacePath: string, session: TabSession): Promise<SaveTabSessionResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.TABS_SAVE_SESSION, { workspacePath, session }),

  loadTabSession: (workspacePath: string): Promise<LoadTabSessionResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.TABS_LOAD_SESSION, { workspacePath }),

  getTabSessionRole: (workspacePath: string): Promise<GetTabSessionRoleResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.TAB_SESSION_GET_ROLE, { workspacePath }),

  onTabSessionRoleChanged: on<TabSessionRoleChangedPayload>(IPC_CHANNELS.TAB_SESSION_ROLE_CHANGED),

  // Recent files (search recency)
  saveRecentFiles: (workspacePath: string, data: RecentFilesData): Promise<SaveRecentFilesResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.RECENT_FILES_SAVE, { workspacePath, data }),

  loadRecentFiles: (workspacePath: string): Promise<LoadRecentFilesResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.RECENT_FILES_LOAD, { workspacePath }),

  /** Merge open/remove/clear operations into the shared recent-files file. */
  applyRecentFileOps: (
    workspacePath: string,
    ops: RecentFileOp[]
  ): Promise<ApplyRecentFilesResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.RECENT_FILES_APPLY, { workspacePath, ops }),

  // Per-note editor UI state (.maek/editor-state.json)
  loadEditorState: (workspacePath: string): Promise<EditorStateData | null> =>
    ipcRenderer.invoke(IPC_CHANNELS.EDITOR_STATE_LOAD, { workspacePath }),

  patchEditorState: (
    workspacePath: string,
    patch: CollapsedHeadingsPatch
  ): Promise<{ success: true } | { success: false; error: string }> =>
    ipcRenderer.invoke(IPC_CHANNELS.EDITOR_STATE_PATCH, { workspacePath, patch }),

  /** Patches written by other windows on the same workspace. */
  onEditorStateChanged: on<{ workspacePath: string; patch: CollapsedHeadingsPatch }>(
    IPC_CHANNELS.EDITOR_STATE_CHANGED
  ),

  // Folder appearance (.maek/folder-appearance.json)
  saveFolderAppearance: (
    workspacePath: string,
    data: FolderAppearanceData
  ): Promise<SaveFolderAppearanceResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FOLDER_APPEARANCE_SAVE, { workspacePath, data }),

  loadFolderAppearance: (workspacePath: string): Promise<LoadFolderAppearanceResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FOLDER_APPEARANCE_LOAD, { workspacePath }),

  // Sidebar favorites (.maek/favorites.json)
  saveFavorites: (workspacePath: string, data: FavoritesData): Promise<SaveFavoritesResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FAVORITES_SAVE, { workspacePath, data }),

  loadFavorites: (workspacePath: string): Promise<LoadFavoritesResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FAVORITES_LOAD, { workspacePath }),

  // App version
  getAppVersion: (): Promise<string> => ipcRenderer.invoke(IPC_CHANNELS.GET_APP_VERSION),

  // Auto-update
  onUpdateAvailable: on<UpdateEventPayload>(IPC_CHANNELS.UPDATE_AVAILABLE),

  onUpdateDownloaded: on<UpdateEventPayload>(IPC_CHANNELS.UPDATE_DOWNLOADED),

  checkForUpdates: (): Promise<CheckForUpdatesResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_CHECK),

  getUpdateState: (): Promise<GetUpdateStateResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_STATE_GET),

  setUpdateState: (patch: SetUpdateStateRequest['patch']): Promise<SetUpdateStateResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_STATE_SET, { patch }),

  onUpdateStateChanged: on<UpdateStateChangedPayload>(IPC_CHANNELS.UPDATE_STATE_CHANGED),

  installUpdateNow: (): Promise<InstallUpdateNowResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_INSTALL_NOW),

  getFilePathForDrop: (file: File): string => {
    const path = webUtils.getPathForFile(file)
    if (!path) return ''
    const value: unknown = ipcRenderer.sendSync(IPC_CHANNELS.NATIVE_REGISTER_FILE, path)
    return value && typeof value === 'object' && 'success' in value && value.success === true
      ? path
      : ''
  },

  // Database feature
  databaseCreate: (
    workspacePath: string,
    folderPath: string,
    name: string,
    schema?: DatabaseColumnSchema[],
    viewType?: DatabaseViewType,
    viewConfig?: ViewTypeConfig
  ): Promise<DatabaseCreateResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_CREATE, {
      workspacePath,
      folderPath,
      name,
      schema,
      viewType,
      viewConfig
    }),

  /** The workspace-wide "All notes" database, created on first use. */
  databaseEnsureWorkspace: (workspacePath: string): Promise<DatabaseCreateResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_ENSURE_WORKSPACE, { workspacePath }),

  databaseDelete: (workspacePath: string, databaseId: string): Promise<DatabaseDeleteResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_DELETE, { workspacePath, databaseId }),

  databaseGetAll: (workspacePath: string): Promise<DatabaseGetAllResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_GET_ALL, { workspacePath }),

  databaseUpdateSchema: (
    workspacePath: string,
    databaseId: string,
    schema: DatabaseColumnSchema[],
    expectedUpdatedAt?: number
  ): Promise<DatabaseUpdateSchemaResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_UPDATE_SCHEMA, {
      workspacePath,
      databaseId,
      schema,
      expectedUpdatedAt
    }),

  databaseGetRows: (workspacePath: string, databaseId: string): Promise<DatabaseGetRowsResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_GET_ROWS, { workspacePath, databaseId }),

  databaseAddRow: (
    workspacePath: string,
    databaseId: string,
    initialValues?: Record<string, unknown>
  ): Promise<DatabaseAddRowResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_ADD_ROW, { workspacePath, databaseId, initialValues }),

  databaseUpdateCell: (
    workspacePath: string,
    databaseId: string,
    rowId: string,
    columnName: string,
    value: unknown,
    expectedRowHash?: string,
    expectedUpdatedAt?: number
  ): Promise<DatabaseUpdateCellResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_UPDATE_CELL, {
      workspacePath,
      databaseId,
      rowId,
      columnName,
      value,
      expectedRowHash,
      expectedUpdatedAt
    }),

  databaseDeleteRow: (
    workspacePath: string,
    databaseId: string,
    rowId: string,
    expectedRowHash?: string,
    expectedUpdatedAt?: number
  ): Promise<DatabaseDeleteRowResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_DELETE_ROW, {
      workspacePath,
      databaseId,
      rowId,
      expectedRowHash,
      expectedUpdatedAt
    }),

  databaseInsertRow: (
    workspacePath: string,
    databaseId: string,
    referenceRowId: string,
    position: 'above' | 'below'
  ): Promise<DatabaseInsertRowResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_INSERT_ROW, {
      workspacePath,
      databaseId,
      referenceRowId,
      position
    }),

  databaseReorderRows: (
    workspacePath: string,
    databaseId: string,
    orderedRowIds: string[]
  ): Promise<DatabaseReorderRowsResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_REORDER_ROWS, { workspacePath, databaseId, orderedRowIds }),

  databaseApplyKanbanDrop: (
    req: DatabaseApplyKanbanDropRequest
  ): Promise<DatabaseApplyKanbanDropResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_APPLY_KANBAN_DROP, req),

  databaseRenameRow: (
    workspacePath: string,
    databaseId: string,
    rowId: string,
    newTitle: string,
    expectedRowHash?: string,
    expectedUpdatedAt?: number
  ): Promise<DatabaseRenameRowResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_RENAME_ROW, {
      workspacePath,
      databaseId,
      rowId,
      newTitle,
      expectedRowHash,
      expectedUpdatedAt
    }),

  databaseSync: (workspacePath: string, databaseId: string): Promise<DatabaseSyncResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_SYNC, { workspacePath, databaseId }),

  databaseRename: (
    workspacePath: string,
    databaseId: string,
    newName: string
  ): Promise<DatabaseRenameResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_RENAME, { workspacePath, databaseId, newName }),

  databaseUpdateViewType: (
    workspacePath: string,
    databaseId: string,
    viewType: DatabaseViewType,
    viewConfig?: ViewTypeConfig
  ): Promise<DatabaseUpdateViewTypeResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_UPDATE_VIEW_TYPE, {
      workspacePath,
      databaseId,
      viewType,
      viewConfig
    }),

  databaseSetActiveView: (
    workspacePath: string,
    databaseId: string,
    viewId: string
  ): Promise<DatabaseSetActiveViewResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_SET_ACTIVE_VIEW, { workspacePath, databaseId, viewId }),

  databaseCreateView: (
    workspacePath: string,
    databaseId: string,
    type: DatabaseCustomViewType
  ): Promise<DatabaseCreateViewResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_CREATE_VIEW, { workspacePath, databaseId, type }),

  databaseUpdateView: (
    workspacePath: string,
    databaseId: string,
    viewId: string,
    patch: { name?: string; config?: DatabaseViewConfigByType[DatabaseCustomViewType] }
  ): Promise<DatabaseUpdateViewResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_UPDATE_VIEW, {
      workspacePath,
      databaseId,
      viewId,
      ...patch
    }),

  databaseDeleteView: (
    workspacePath: string,
    databaseId: string,
    viewId: string
  ): Promise<DatabaseDeleteViewResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.DB_DELETE_VIEW, { workspacePath, databaseId, viewId }),

  onDatabaseRowsChanged: on<{ workspacePath: string; databaseId: string }>(
    IPC_CHANNELS.DB_ROWS_CHANGED
  ),

  backlinksGet: (workspacePath: string, path: string): Promise<BacklinksGetResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.BACKLINKS_GET, { workspacePath, path }),

  backlinksRebuild: (workspacePath: string): Promise<BacklinksRebuildResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.BACKLINKS_REBUILD, { workspacePath }),

  onBacklinksChanged: on<BacklinksChangedEvent>(IPC_CHANNELS.BACKLINKS_CHANGED),

  /** Whether the backlink index of a workspace is being reconciled with disk. */
  onBacklinksStatus: on<BacklinksStatusEvent>(IPC_CHANNELS.BACKLINKS_STATUS),

  onDatabaseRegistryChanged: on<{ workspacePath: string }>(IPC_CHANNELS.DB_REGISTRY_CHANGED),

  // Onboarding
  getOnboardingSeen: (): Promise<GetOnboardingSeenResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.ONBOARDING_GET_SEEN),

  setOnboardingSeen: (): Promise<SetOnboardingSeenResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.ONBOARDING_SET_SEEN),

  // Diagnostics: fire-and-forget renderer → main. Bounded/redacted in main.
  recordDiagnostic: (record: DiagnosticsRecordRequest): void =>
    ipcRenderer.send(IPC_CHANNELS.DIAGNOSTICS_RECORD, record)
}

export type MaekApi = typeof api

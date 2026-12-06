import type { DatabaseSyncProgressEvent, CsvWriteRequest, CsvWriteResult } from '../shared/types'
import type { XlsxPreviewRequest, XlsxPreviewResult } from '../shared/xlsxPreview'
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { APP_UI_URL, isAppDocument } from '../shared/appDocument'
import { IPC_CHANNELS } from '../shared/constants'
import type {
  CustomPageActionResult,
  CustomPageGrantEvent,
  CustomPageOpenFileEvent,
  CustomPagePermissionEvent,
  CustomPageStateResult,
  OpenDirectoryResult,
  PickDirectoryRequest,
  PickDirectoryResult,
  LastWorkspaceResult,
  GetWindowLaunchContextResult,
  SetWindowWorkspaceContextRequest,
  SetPinchZoomEnabledRequest,
  OpenWorkspaceInNewWindowRequest,
  OpenPathInNewWindowRequest,
  OpenInNewWindowResult,
  OpenExternalUrlResult,
  OpenWorkspacePathResult,
  ExplorerSettings,
  GetExplorerSettingsResult,
  ListHiddenEntriesResult,
  SetExplorerSettingsResult,
  GetWorkspaceBootstrapStateResult,
  CreateInitialWorkspaceRequest,
  CreateInitialWorkspaceResult,
  FileChangeList,
  RescanDirectoryResult,
  ScanFolderResult,
  RescanWorkspaceResult,
  ReconcileDirectoriesRequest,
  ReconcileDirectoriesResult,
  PathsExistOptions,
  FileDiskStat,
  WatchStatusEvent,
  MoveFileResult,
  ReadFileResult,
  GetFileViewKindResult,
  PreviewFormat,
  ReadPreviewSourceResult,
  OpenMediaStreamResult,
  OpenFileInDefaultAppResult,
  WriteFileOptions,
  WriteFileResult,
  DeleteFileResult,
  CopyFileResult,
  ImportFileResult,
  ReadClipboardFilePathsResult,
  CreateFileResult,
  CreateFolderResult,
  OpenEditorImageDialogRequest,
  OpenEditorImageDialogResult,
  ReadEditorClipboardSourcesResult,
  ImportNoteImagesRequest,
  ImportNoteImagesResult,
  AppSettingsData,
  GetAppSettingsResult,
  SetAppSettingsResult,
  GetAgentSkillPromptResult,
  GetAgentSkillSourceResult,
  GetAgentSkillsStatusResult,
  InstallAgentSkillRequest,
  InstallAgentSkillResult,
  RevealAgentSkillRequest,
  RevealAgentSkillResult,
  UninstallAgentSkillRequest,
  UninstallAgentSkillResult,
  GetWorkspaceFoldersResult,
  AddWorkspaceFolderResult,
  RemoveWorkspaceFolderResult,
  MaekWorkspace,
  MaekInitResult,
  GetWorkspacesResult,
  RegisterWorkspaceResult,
  UnregisterWorkspaceResult,
  TabSession,
  SaveTabSessionResult,
  LoadTabSessionResult,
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
  UpdateEventPayload,
  CheckForUpdatesResult,
  UpdateStateChangedPayload,
  GetUpdateStateResult,
  SetUpdateStateRequest,
  SetUpdateStateResult,
  InstallUpdateNowResult,
  DatabaseColumnSchema,
  BacklinksChangedEvent,
  BacklinksGetResult,
  BacklinksRebuildResult,
  BacklinksStatusEvent,
  WorkspaceScanProgressEvent,
  DatabaseCreateResult,
  DatabaseDeleteResult,
  DatabaseGetAllResult,
  DatabaseUpdateSchemaResult,
  DatabaseGetRowsResult,
  DatabaseAddRowResult,
  DatabaseInsertRowResult,
  DatabaseReorderRowsResult,
  DatabaseApplyKanbanDropRequest,
  DatabaseApplyKanbanDropResult,
  DatabaseRenameRowResult,
  DatabaseUpdateCellResult,
  DatabaseDeleteRowResult,
  DatabaseRenameResult,
  DatabaseSyncResult,
  DatabaseUpdateViewTypeResult,
  DatabaseSetActiveViewResult,
  DatabaseCreateViewResult,
  DatabaseUpdateViewResult,
  DatabaseDeleteViewResult,
  DatabaseCustomViewType,
  DatabaseViewConfigByType,
  DatabaseViewType,
  ViewTypeConfig,
  WatchScope,
  GetOnboardingSeenResult,
  SetOnboardingSeenResult,
  DiagnosticsRecordRequest
} from '../shared/types'
import type {
  CollapsedHeadingsPatch,
  EditorStateData,
  RecentFileOp
} from '../shared/workspaceMetadata'

// Custom APIs for renderer
const api = {
  /**
   * Opens a native directory picker dialog and scans the selected folder
   * @returns Promise with scan result or error/cancellation info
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
   * @returns Promise with validation result and stored path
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
   * @param path - Absolute path to the workspace folder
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
   * @param path - Absolute path to the workspace folder
   * @returns Promise with scan result or error info
   */
  openWorkspacePath: (path: string, requestId?: string): Promise<OpenWorkspacePathResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_OPEN_PATH, { path, requestId }),

  /**
   * Aborts the scan of an in-flight `openWorkspacePath` call. The call then
   * resolves with `{ success: false, cancelled: true }`.
   */
  cancelWorkspaceOpen: (requestId: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_CANCEL_OPEN, { requestId }),

  /** Entries found so far by an `openWorkspacePath` scan (about every 250 ms). */
  onDatabaseSyncProgress: (callback: (event: DatabaseSyncProgressEvent) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: DatabaseSyncProgressEvent): void =>
      callback(payload)
    ipcRenderer.on(IPC_CHANNELS.DATABASE_SYNC_PROGRESS, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.DATABASE_SYNC_PROGRESS, handler)
  },
  onWorkspaceScanProgress: (
    callback: (payload: WorkspaceScanProgressEvent) => void
  ): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, payload: WorkspaceScanProgressEvent): void =>
      callback(payload)
    ipcRenderer.on(IPC_CHANNELS.WORKSPACE_SCAN_PROGRESS, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.WORKSPACE_SCAN_PROGRESS, handler)
  },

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
   * @param rootPath - Absolute path to the workspace folder to watch
   */
  startWatching: (rootPath: string): Promise<{ success: boolean }> =>
    ipcRenderer.invoke(IPC_CHANNELS.WATCH_START, rootPath),

  updateWatchScope: (scope: WatchScope): Promise<{ success: boolean }> =>
    ipcRenderer.invoke(IPC_CHANNELS.WATCH_UPDATE_SCOPE, scope),

  /**
   * Stop watching the current directory
   */
  stopWatching: (req = {}): Promise<{ success: boolean }> =>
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
  onWatchStatus: (callback: (event: WatchStatusEvent) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: WatchStatusEvent): void => {
      callback(payload)
    }
    ipcRenderer.on(IPC_CHANNELS.WATCH_STATUS, handler)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.WATCH_STATUS, handler)
    }
  },

  /**
   * Subscribe to file change events
   * @param callback - Function to call when changes are received
   * @returns Unsubscribe function
   */
  onFileChanges: (callback: (changes: FileChangeList) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, changes: FileChangeList): void => {
      callback(changes)
    }
    ipcRenderer.on(IPC_CHANNELS.FILE_CHANGES, handler)

    // Return unsubscribe function
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.FILE_CHANGES, handler)
    }
  },

  /**
   * Subscribe to file content change events (external modifications)
   * @param callback - Function called with the changed file's absolute path
   * @returns Unsubscribe function
   */
  onFileContentChanged: (callback: (filePath: string) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, filePath: string): void => {
      callback(filePath)
    }
    ipcRenderer.on(IPC_CHANNELS.FILE_CONTENT_CHANGED, handler)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.FILE_CONTENT_CHANGED, handler)
    }
  },

  /**
   * Move a file or folder to a new location
   * @param sourcePath - Absolute path to the source file/folder
   * @param destPath - Absolute path to the destination (including new name)
   * @returns Promise with success or error result
   */
  moveFile: (sourcePath: string, destPath: string): Promise<MoveFileResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_MOVE, { sourcePath, destPath }),

  /**
   * Read a file with markdown capability detection
   * @param filePath - Absolute path to the file
   * @returns Promise with markdown content or unsupported metadata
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

  /** Releases an HTML page mount when its preview closes or reloads. */
  openBrowserPage: (filePath: string): Promise<import('../shared/types').OpenBrowserPageResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.CUSTOM_PAGE_OPEN_BROWSER, { filePath }),
  stopBrowserPage: (mountId: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.CUSTOM_PAGE_STOP_BROWSER, { mountId }),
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

  onCustomPagePermission: (callback: (event: CustomPagePermissionEvent) => void): (() => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      payload: CustomPagePermissionEvent
    ): void => {
      callback(payload)
    }
    ipcRenderer.on(IPC_CHANNELS.CUSTOM_PAGE_PERMISSION, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.CUSTOM_PAGE_PERMISSION, handler)
  },

  onCustomPageOpenFile: (callback: (event: CustomPageOpenFileEvent) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: CustomPageOpenFileEvent): void =>
      callback(payload)
    ipcRenderer.on(IPC_CHANNELS.CUSTOM_PAGE_OPEN_FILE, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.CUSTOM_PAGE_OPEN_FILE, handler)
  },

  onCustomPageGrant: (callback: (event: CustomPageGrantEvent) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: CustomPageGrantEvent): void => {
      callback(payload)
    }
    ipcRenderer.on(IPC_CHANNELS.CUSTOM_PAGE_GRANT, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.CUSTOM_PAGE_GRANT, handler)
  },

  /**
   * Opens a file with the operating system's default application.
   */
  openFileInDefaultApp: (filePath: string): Promise<OpenFileInDefaultAppResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_OPEN_IN_DEFAULT_APP, { filePath }),

  /**
   * Write content to a file (UTF-8)
   * @param filePath - Absolute path to the file
   * @param content - Text content to write
   * @param options - Conflict baseline / force / create-only flags
   * @returns Promise with the new disk baseline or a coded error
   */
  writeCsv: (request: CsvWriteRequest): Promise<CsvWriteResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.CSV_WRITE, request),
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
  restoreSnapshot: (token: string): Promise<import('../shared/types').RestoreSnapshotResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_RESTORE_SNAPSHOT, { token }),
  discardSnapshots: (tokens: string[]): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_DISCARD_SNAPSHOTS, { tokens }),
  validateFileUndo: (
    paths: string[],
    tokens: string[]
  ): Promise<import('../shared/types').UndoValidationResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_VALIDATE_UNDO, { paths, tokens }),

  revealFile: (filePath: string): Promise<import('../shared/types').RevealFileResult> =>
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

  onTabSessionRoleChanged: (
    callback: (payload: TabSessionRoleChangedPayload) => void
  ): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, payload: TabSessionRoleChangedPayload): void =>
      callback(payload)
    ipcRenderer.on(IPC_CHANNELS.TAB_SESSION_ROLE_CHANGED, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.TAB_SESSION_ROLE_CHANGED, handler)
  },

  // Recent files (search recency)
  saveRecentFiles: (workspacePath: string, data: RecentFilesData): Promise<SaveRecentFilesResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.RECENT_FILES_SAVE, { workspacePath, data }),

  loadRecentFiles: (workspacePath: string): Promise<LoadRecentFilesResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.RECENT_FILES_LOAD, { workspacePath }),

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

  onEditorStateChanged: (
    callback: (payload: { workspacePath: string; patch: CollapsedHeadingsPatch }) => void
  ): (() => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      payload: { workspacePath: string; patch: CollapsedHeadingsPatch }
    ): void => callback(payload)
    ipcRenderer.on(IPC_CHANNELS.EDITOR_STATE_CHANGED, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.EDITOR_STATE_CHANGED, handler)
  },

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
  onUpdateAvailable: (callback: (payload: UpdateEventPayload) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, payload: UpdateEventPayload): void =>
      callback(payload)
    ipcRenderer.on(IPC_CHANNELS.UPDATE_AVAILABLE, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.UPDATE_AVAILABLE, handler)
  },

  onUpdateDownloaded: (callback: (payload: UpdateEventPayload) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, payload: UpdateEventPayload): void =>
      callback(payload)
    ipcRenderer.on(IPC_CHANNELS.UPDATE_DOWNLOADED, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.UPDATE_DOWNLOADED, handler)
  },

  checkForUpdates: (): Promise<CheckForUpdatesResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_CHECK),

  getUpdateState: (): Promise<GetUpdateStateResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_STATE_GET),

  setUpdateState: (patch: SetUpdateStateRequest['patch']): Promise<SetUpdateStateResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.UPDATE_STATE_SET, { patch }),

  onUpdateStateChanged: (callback: (payload: UpdateStateChangedPayload) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, payload: UpdateStateChangedPayload): void =>
      callback(payload)
    ipcRenderer.on(IPC_CHANNELS.UPDATE_STATE_CHANGED, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.UPDATE_STATE_CHANGED, handler)
  },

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

  onDatabaseRowsChanged: (
    callback: (payload: { workspacePath: string; databaseId: string }) => void
  ): (() => void) => {
    const handler = (
      _: Electron.IpcRendererEvent,
      payload: { workspacePath: string; databaseId: string }
    ): void => callback(payload)
    ipcRenderer.on(IPC_CHANNELS.DB_ROWS_CHANGED, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.DB_ROWS_CHANGED, handler)
  },

  backlinksGet: (workspacePath: string, path: string): Promise<BacklinksGetResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.BACKLINKS_GET, { workspacePath, path }),

  backlinksRebuild: (workspacePath: string): Promise<BacklinksRebuildResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.BACKLINKS_REBUILD, { workspacePath }),

  onBacklinksChanged: (callback: (payload: BacklinksChangedEvent) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, payload: BacklinksChangedEvent): void =>
      callback(payload)
    ipcRenderer.on(IPC_CHANNELS.BACKLINKS_CHANGED, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.BACKLINKS_CHANGED, handler)
  },

  onBacklinksStatus: (callback: (payload: BacklinksStatusEvent) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, payload: BacklinksStatusEvent): void =>
      callback(payload)
    ipcRenderer.on(IPC_CHANNELS.BACKLINKS_STATUS, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.BACKLINKS_STATUS, handler)
  },

  onDatabaseRegistryChanged: (
    callback: (payload: { workspacePath: string }) => void
  ): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, payload: { workspacePath: string }): void =>
      callback(payload)
    ipcRenderer.on(IPC_CHANNELS.DB_REGISTRY_CHANGED, handler)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.DB_REGISTRY_CHANGED, handler)
  },

  // Onboarding
  getOnboardingSeen: (): Promise<GetOnboardingSeenResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.ONBOARDING_GET_SEEN),

  setOnboardingSeen: (): Promise<SetOnboardingSeenResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.ONBOARDING_SET_SEEN),

  // Diagnostics: fire-and-forget renderer → main. Bounded/redacted in main.
  recordDiagnostic: (record: DiagnosticsRecordRequest): void =>
    ipcRenderer.send(IPC_CHANNELS.DIAGNOSTICS_RECORD, record)
}

const documentArgument = process.argv.find((value) => value.startsWith('--maek-ui-document='))
const expectedDocument = documentArgument
  ? decodeURIComponent(documentArgument.slice('--maek-ui-document='.length))
  : APP_UI_URL
if (
  process.contextIsolated &&
  process.isMainFrame &&
  isAppDocument(window.location.href, expectedDocument)
) {
  // Chromium can commit about:blank without Electron's cancellable navigation
  // events. Install this first, in the isolated world, before app scripts run.
  const navigation = (
    window as Window & {
      navigation?: {
        addEventListener(
          type: 'navigate',
          listener: (event: Event & { destination: { url: string } }) => void,
          options: { capture: boolean }
        ): void
      }
    }
  ).navigation
  navigation?.addEventListener(
    'navigate',
    (event) => {
      if (!isAppDocument(event.destination.url, expectedDocument)) event.preventDefault()
    },
    { capture: true }
  )
  try {
    if (localStorage.getItem('maek-csv-view-migrated') !== '1') {
      const views: unknown = ipcRenderer.sendSync(IPC_CHANNELS.UI_RESTORE_CSV_VIEW)
      if (views && typeof views === 'object')
        for (const [key, value] of Object.entries(views)) {
          if (
            key.startsWith('csv-view:') &&
            typeof value === 'string' &&
            localStorage.getItem(key) === null
          )
            localStorage.setItem(key, value)
        }
      localStorage.setItem('maek-csv-view-migrated', '1')
    }
  } catch {
    /* Editing remains available when browser storage is disabled or full. */
  }
  contextBridge.exposeInMainWorld('api', api)
  // This channel is private to isolated preload. Synthetic DOM events cannot
  // mint filesystem permissions, even if the app UI JavaScript is compromised.
  const recordPaste = (): void => {
    ipcRenderer.sendSync(IPC_CHANNELS.NATIVE_PASTE)
  }
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.isTrusted && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v')
        recordPaste()
    },
    true
  )
  window.addEventListener(
    'paste',
    (event) => {
      if (event.isTrusted) recordPaste()
    },
    true
  )
}

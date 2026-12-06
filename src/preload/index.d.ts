import type { DatabaseSyncProgressEvent, CsvWriteRequest, CsvWriteResult } from '../shared/types'
import type { XlsxPreviewRequest, XlsxPreviewResult } from '../shared/xlsxPreview'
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
  SetUpdateStateResult,
  PersistedUpdateState,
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
  GetOnboardingSeenResult,
  SetOnboardingSeenResult,
  DiagnosticsRecordRequest
} from '../shared/types'
import type {
  CollapsedHeadingsPatch,
  EditorStateData,
  RecentFileOp
} from '../shared/workspaceMetadata'

/**
 * Type definition for the custom API exposed to renderer
 */
export interface MaekAPI {
  /**
   * Opens a native directory picker dialog and scans the selected folder
   */
  openDirectory: () => Promise<OpenDirectoryResult>

  /**
   * Opens a native directory picker dialog without scanning the selected folder
   */
  pickDirectory: (req: PickDirectoryRequest) => Promise<PickDirectoryResult>

  /**
   * Gets the last opened workspace path from session storage
   */
  getLastWorkspace: () => Promise<LastWorkspaceResult>

  /**
   * Gets the launch context for the current window.
   */
  getWindowLaunchContext: () => Promise<GetWindowLaunchContextResult>

  /**
   * Saves the current workspace path to session storage
   */
  setLastWorkspace: (path: string) => Promise<void>

  /**
   * Updates the workspace currently shown in this window.
   */
  setWindowWorkspaceContext: (req: SetWindowWorkspaceContextRequest) => Promise<void>

  /**
   * Enables or disables pinch gesture dispatch for the current window.
   */
  setPinchZoomEnabled: (req: SetPinchZoomEnabledRequest) => Promise<void>

  /**
   * Opens the given workspace in a separate window.
   */
  openWorkspaceInNewWindow: (req: OpenWorkspaceInNewWindowRequest) => Promise<OpenInNewWindowResult>

  /**
   * Opens the given file or folder in a separate window scoped to the same workspace.
   */
  openPathInNewWindow: (req: OpenPathInNewWindowRequest) => Promise<OpenInNewWindowResult>

  /**
   * Opens an external URL with the operating system's default app.
   */
  openExternalUrl: (url: string) => Promise<OpenExternalUrlResult>

  /**
   * Opens a workspace by path directly (no dialog)
   */
  openWorkspacePath: (path: string, requestId?: string) => Promise<OpenWorkspacePathResult>

  /** Aborts the scan of an in-flight `openWorkspacePath` call. */
  cancelWorkspaceOpen: (requestId: string) => Promise<void>

  /** Entries found so far by an `openWorkspacePath` scan (about every 250 ms). */
  onDatabaseSyncProgress: (callback: (event: DatabaseSyncProgressEvent) => void) => () => void
  onWorkspaceScanProgress: (callback: (payload: WorkspaceScanProgressEvent) => void) => () => void

  /** Reads the workspace's explorer settings (`.maek/explorer-settings.json`). */
  getExplorerSettings: (rootPath: string) => Promise<GetExplorerSettingsResult>

  /** Lists dot-prefixed files and folders in the workspace for the settings page. */
  listHiddenEntries: (rootPath: string) => Promise<ListHiddenEntriesResult>

  /** Saves explorer settings and applies them to this workspace's watchers. */
  setExplorerSettings: (
    rootPath: string,
    settings: ExplorerSettings
  ) => Promise<SetExplorerSettingsResult>

  /**
   * Returns whether the first-workspace setup modal should be shown
   */
  getWorkspaceBootstrapState: () => Promise<GetWorkspaceBootstrapStateResult>

  /**
   * Creates and opens the first workspace under the selected parent path
   */
  createInitialWorkspace: (
    req: CreateInitialWorkspaceRequest
  ) => Promise<CreateInitialWorkspaceResult>

  /**
   * Start watching a directory for file changes
   */
  startWatching: (rootPath: string) => Promise<{ success: boolean }>

  /**
   * Update focused watcher paths for reduced large-workspace watching.
   */
  updateWatchScope: (scope: import('@shared/types').WatchScope) => Promise<{ success: boolean }>

  /**
   * Stop watching the current directory
   */
  stopWatching: (req?: import('@shared/types').StopWatchingRequest) => Promise<{ success: boolean }>

  /**
   * Rescan a single directory one level deep (orphan recovery).
   */
  rescanDirectory: (absPath: string, rootPath: string) => Promise<RescanDirectoryResult>

  /** Reads one folder's whole subtree (loads a folder kept unread until opened). */
  scanFolder: (absPath: string, rootPath: string) => Promise<ScanFolderResult>

  /**
   * Full workspace rescan triggered by the manual refresh button.
   */
  rescanWorkspace: () => Promise<RescanWorkspaceResult>

  /**
   * Compare visible folders with disk; returns the missing adds/deletes.
   */
  reconcileDirectories: (req: ReconcileDirectoriesRequest) => Promise<ReconcileDirectoriesResult>
  statBatch: (paths: string[]) => Promise<Array<FileDiskStat | null>>
  pathsExist: (paths: string[], options?: PathsExistOptions) => Promise<boolean[]>

  /**
   * Subscribe to watcher health (restart recovered / gave up).
   */
  onWatchStatus: (callback: (event: WatchStatusEvent) => void) => () => void

  /**
   * Subscribe to file change events
   * @returns Unsubscribe function
   */
  onFileChanges: (callback: (changes: FileChangeList) => void) => () => void

  /**
   * Subscribe to file content change events (external modifications)
   * @returns Unsubscribe function
   */
  onFileContentChanged: (callback: (filePath: string) => void) => () => void

  /**
   * Move a file or folder to a new location
   */
  moveFile: (sourcePath: string, destPath: string) => Promise<MoveFileResult>

  /**
   * Read a file with markdown capability detection
   */
  readFile: (filePath: string) => Promise<ReadFileResult>

  /**
   * Resolves which view kind should be used when opening a file.
   */
  getFileViewKind: (filePath: string) => Promise<GetFileViewKindResult>

  /**
   * Opens a video for playback as a `maek-media:` URL that serves byte ranges.
   * Close the returned token when the player goes away.
   */
  openMediaStream: (filePath: string) => Promise<OpenMediaStreamResult>
  closeMediaStream: (token: string) => Promise<void>

  /**
   * Reads the raw source bytes for a supported preview file.
   */
  readPreviewSource: (
    filePath: string,
    preferredFormat?: PreviewFormat
  ) => Promise<ReadPreviewSourceResult>

  readXlsxPreview: (request: XlsxPreviewRequest) => Promise<XlsxPreviewResult>
  cancelXlsxPreview: (requestId: string) => Promise<void>

  /** Releases an HTML page mount when its preview closes or reloads. */
  openBrowserPage: (filePath: string) => Promise<import('../shared/types').OpenBrowserPageResult>
  stopBrowserPage: (mountId: string) => Promise<void>
  customPageUnmount: (mountId: string) => Promise<void>

  customPageState: (mountId: string) => Promise<CustomPageStateResult>

  /** Answers a page's first save request. */
  customPageDecide: (requestId: string, allow: boolean) => Promise<CustomPageActionResult>

  /** Allows or locks saving for the page shown by a mount. */
  customPageSetGrant: (mountId: string, granted: boolean) => Promise<CustomPageActionResult>

  /** Whether an open page saved the current version of its own HTML file. */
  customPageIsSelfSave: (filePath: string) => Promise<boolean>

  onCustomPagePermission: (callback: (event: CustomPagePermissionEvent) => void) => () => void

  onCustomPageGrant: (callback: (event: CustomPageGrantEvent) => void) => () => void
  onCustomPageOpenFile: (callback: (event: CustomPageOpenFileEvent) => void) => () => void

  /**
   * Opens a file with the operating system's default application.
   */
  openFileInDefaultApp: (filePath: string) => Promise<OpenFileInDefaultAppResult>

  /**
   * Write content to a file (UTF-8). Pass `base` to refuse the write when the
   * file changed or disappeared since it was read (atomic replacement).
   */
  writeCsv: (request: CsvWriteRequest) => Promise<CsvWriteResult>
  writeFile: (
    filePath: string,
    content: string,
    options?: WriteFileOptions
  ) => Promise<WriteFileResult>

  deleteFile: (
    filePath: string,
    captureUndo?: boolean,
    options?: { permanent?: boolean; requireUndo?: boolean }
  ) => Promise<DeleteFileResult>
  restoreSnapshot: (token: string) => Promise<import('../shared/types').RestoreSnapshotResult>
  discardSnapshots: (tokens: string[]) => Promise<void>
  validateFileUndo: (
    paths: string[],
    tokens: string[]
  ) => Promise<import('../shared/types').UndoValidationResult>

  revealFile: (filePath: string) => Promise<import('../shared/types').RevealFileResult>
  copyFile: (sourcePath: string, destDir: string) => Promise<CopyFileResult>

  importFile: (sourcePath: string, destDir: string) => Promise<ImportFileResult>

  readClipboardFilePaths: () => Promise<ReadClipboardFilePathsResult>

  createFile: (filePath: string) => Promise<CreateFileResult>

  createFolder: (folderPath: string) => Promise<CreateFolderResult>

  editorOpenImageDialog: (req: OpenEditorImageDialogRequest) => Promise<OpenEditorImageDialogResult>

  editorReadClipboardSources: () => ReadEditorClipboardSourcesResult

  editorImportNoteImages: (req: ImportNoteImagesRequest) => Promise<ImportNoteImagesResult>

  // Settings - App Settings
  getAppSettings: () => Promise<GetAppSettingsResult>
  setAppSettings: (settings: Partial<AppSettingsData>) => Promise<SetAppSettingsResult>

  // Agent skills (bundled skill installer)
  getAgentSkillsStatus: () => Promise<GetAgentSkillsStatusResult>
  installAgentSkill: (req: InstallAgentSkillRequest) => Promise<InstallAgentSkillResult>
  uninstallAgentSkill: (req: UninstallAgentSkillRequest) => Promise<UninstallAgentSkillResult>
  getAgentSkillPrompt: (skillId: string) => Promise<GetAgentSkillPromptResult>
  getAgentSkillSource: (skillId: string) => Promise<GetAgentSkillSourceResult>
  revealAgentSkill: (req: RevealAgentSkillRequest) => Promise<RevealAgentSkillResult>

  // Settings - Workspace Folders (legacy)
  getWorkspaceFolders: () => Promise<GetWorkspaceFoldersResult>
  addWorkspaceFolder: (folderPath: string) => Promise<AddWorkspaceFolderResult>
  removeWorkspaceFolder: (folderPath: string) => Promise<RemoveWorkspaceFolderResult>

  // .maek Workspace Management
  initMaek: (workspacePath: string) => Promise<MaekInitResult>
  getWorkspaces: () => Promise<GetWorkspacesResult>
  registerWorkspace: (workspace: MaekWorkspace) => Promise<RegisterWorkspaceResult>
  unregisterWorkspace: (path: string) => Promise<UnregisterWorkspaceResult>

  // Tab session persistence
  saveTabSession: (workspacePath: string, session: TabSession) => Promise<SaveTabSessionResult>
  loadTabSession: (workspacePath: string) => Promise<LoadTabSessionResult>
  getTabSessionRole: (workspacePath: string) => Promise<GetTabSessionRoleResult>
  onTabSessionRoleChanged: (callback: (payload: TabSessionRoleChangedPayload) => void) => () => void

  // Recent files (search recency)
  saveRecentFiles: (workspacePath: string, data: RecentFilesData) => Promise<SaveRecentFilesResult>
  loadRecentFiles: (workspacePath: string) => Promise<LoadRecentFilesResult>
  /** Merge open/remove/clear operations into the shared recent-files file. */
  applyRecentFileOps: (
    workspacePath: string,
    ops: RecentFileOp[]
  ) => Promise<ApplyRecentFilesResult>

  // Per-note editor UI state (.maek/editor-state.json)
  loadEditorState: (workspacePath: string) => Promise<EditorStateData | null>
  patchEditorState: (
    workspacePath: string,
    patch: CollapsedHeadingsPatch
  ) => Promise<{ success: true } | { success: false; error: string }>
  /** Patches written by other windows on the same workspace. */
  onEditorStateChanged: (
    callback: (payload: { workspacePath: string; patch: CollapsedHeadingsPatch }) => void
  ) => () => void

  // Folder appearance (.maek/folder-appearance.json)
  saveFolderAppearance: (
    workspacePath: string,
    data: FolderAppearanceData
  ) => Promise<SaveFolderAppearanceResult>
  loadFolderAppearance: (workspacePath: string) => Promise<LoadFolderAppearanceResult>

  // Sidebar favorites (.maek/favorites.json)
  saveFavorites: (workspacePath: string, data: FavoritesData) => Promise<SaveFavoritesResult>
  loadFavorites: (workspacePath: string) => Promise<LoadFavoritesResult>

  // App version
  getAppVersion: () => Promise<string>

  // Auto-update
  onUpdateAvailable: (callback: (payload: UpdateEventPayload) => void) => () => void
  onUpdateDownloaded: (callback: (payload: UpdateEventPayload) => void) => () => void
  checkForUpdates: () => Promise<CheckForUpdatesResult>
  getUpdateState: () => Promise<GetUpdateStateResult>
  setUpdateState: (patch: Partial<PersistedUpdateState>) => Promise<SetUpdateStateResult>
  onUpdateStateChanged: (callback: (payload: UpdateStateChangedPayload) => void) => () => void
  installUpdateNow: () => Promise<InstallUpdateNowResult>

  getFilePathForDrop: (file: File) => string

  // Database feature
  databaseCreate: (
    workspacePath: string,
    folderPath: string,
    name: string,
    schema?: DatabaseColumnSchema[],
    viewType?: DatabaseViewType,
    viewConfig?: ViewTypeConfig
  ) => Promise<DatabaseCreateResult>
  /** The workspace-wide "All notes" database, created on first use. */
  databaseEnsureWorkspace: (workspacePath: string) => Promise<DatabaseCreateResult>
  databaseDelete: (workspacePath: string, databaseId: string) => Promise<DatabaseDeleteResult>
  databaseGetAll: (workspacePath: string) => Promise<DatabaseGetAllResult>
  databaseUpdateSchema: (
    workspacePath: string,
    databaseId: string,
    schema: DatabaseColumnSchema[],
    expectedUpdatedAt?: number
  ) => Promise<DatabaseUpdateSchemaResult>
  databaseGetRows: (workspacePath: string, databaseId: string) => Promise<DatabaseGetRowsResult>
  databaseAddRow: (
    workspacePath: string,
    databaseId: string,
    initialValues?: Record<string, unknown>
  ) => Promise<DatabaseAddRowResult>
  databaseUpdateCell: (
    workspacePath: string,
    databaseId: string,
    rowId: string,
    columnName: string,
    value: unknown,
    expectedRowHash?: string,
    expectedUpdatedAt?: number
  ) => Promise<DatabaseUpdateCellResult>
  databaseDeleteRow: (
    workspacePath: string,
    databaseId: string,
    rowId: string,
    expectedRowHash?: string,
    expectedUpdatedAt?: number
  ) => Promise<DatabaseDeleteRowResult>
  databaseInsertRow: (
    workspacePath: string,
    databaseId: string,
    referenceRowId: string,
    position: 'above' | 'below'
  ) => Promise<DatabaseInsertRowResult>
  databaseReorderRows: (
    workspacePath: string,
    databaseId: string,
    orderedRowIds: string[]
  ) => Promise<DatabaseReorderRowsResult>
  databaseApplyKanbanDrop: (
    req: DatabaseApplyKanbanDropRequest
  ) => Promise<DatabaseApplyKanbanDropResult>
  databaseRenameRow: (
    workspacePath: string,
    databaseId: string,
    rowId: string,
    newTitle: string,
    expectedRowHash?: string,
    expectedUpdatedAt?: number
  ) => Promise<DatabaseRenameRowResult>
  databaseSync: (workspacePath: string, databaseId: string) => Promise<DatabaseSyncResult>
  databaseRename: (
    workspacePath: string,
    databaseId: string,
    newName: string
  ) => Promise<DatabaseRenameResult>
  databaseUpdateViewType: (
    workspacePath: string,
    databaseId: string,
    viewType: DatabaseViewType,
    viewConfig?: ViewTypeConfig
  ) => Promise<DatabaseUpdateViewTypeResult>
  databaseSetActiveView: (
    workspacePath: string,
    databaseId: string,
    viewId: string
  ) => Promise<DatabaseSetActiveViewResult>
  databaseCreateView: (
    workspacePath: string,
    databaseId: string,
    type: DatabaseCustomViewType
  ) => Promise<DatabaseCreateViewResult>
  databaseUpdateView: (
    workspacePath: string,
    databaseId: string,
    viewId: string,
    patch: { name?: string; config?: DatabaseViewConfigByType[DatabaseCustomViewType] }
  ) => Promise<DatabaseUpdateViewResult>
  databaseDeleteView: (
    workspacePath: string,
    databaseId: string,
    viewId: string
  ) => Promise<DatabaseDeleteViewResult>
  onDatabaseRowsChanged: (
    callback: (payload: { workspacePath: string; databaseId: string }) => void
  ) => () => void
  backlinksGet: (workspacePath: string, path: string) => Promise<BacklinksGetResult>
  backlinksRebuild: (workspacePath: string) => Promise<BacklinksRebuildResult>
  onBacklinksChanged: (callback: (payload: BacklinksChangedEvent) => void) => () => void
  /** Whether the backlink index of a workspace is being reconciled with disk. */
  onBacklinksStatus: (callback: (payload: BacklinksStatusEvent) => void) => () => void
  onDatabaseRegistryChanged: (callback: (payload: { workspacePath: string }) => void) => () => void

  // Onboarding
  getOnboardingSeen: () => Promise<GetOnboardingSeenResult>
  setOnboardingSeen: () => Promise<SetOnboardingSeenResult>
  recordDiagnostic: (record: DiagnosticsRecordRequest) => void
}

declare global {
  interface Window {
    api: MaekAPI
  }
}

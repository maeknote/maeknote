import type { CsvWriteRequest, CsvWriteResult } from '../shared/types'
import { ElectronAPI } from '@electron-toolkit/preload'
import type {
  CustomPageActionResult,
  CustomPageGrantEvent,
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
  SetExplorerSettingsResult,
  GetWorkspaceBootstrapStateResult,
  CreateInitialWorkspaceRequest,
  CreateInitialWorkspaceResult,
  FileChangeList,
  RescanDirectoryResult,
  RescanWorkspaceResult,
  MoveFileResult,
  ReadFileResult,
  GetFileViewKindResult,
  PreviewFormat,
  ReadPreviewSourceResult,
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
  GetAgentSkillsResult,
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
  UpdateEventPayload,
  CheckForUpdatesResult,
  UpdateStateChangedPayload,
  GetUpdateStateResult,
  SetUpdateStateResult,
  PersistedUpdateState,
  InstallUpdateNowResult,
  DatabaseColumnSchema,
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
  SetOnboardingSeenResult
} from '../shared/types'
import type {
  CollapsedHeadingsPatch,
  EditorStateData,
  RecentFileOp
} from '../shared/workspaceMetadata'
import type {
  GetRecordingWindowContextResult,
  ImportAudioResult,
  MeetingArtifactSummaryResult,
  MeetingModelCatalogResult,
  MeetingModelDownloadRequest,
  MeetingModelRemoveRequest,
  MeetingModelStatusesResult,
  MeetingModelStatus,
  MeetingModelStatusResult,
  MeetingNotesResult,
  MeetingRecordingAudioSourceRequest,
  MeetingRecordingAudioSourceResult,
  MeetingRecordingControlRequest,
  MeetingRecordingFailRequest,
  MeetingRecordingPermissionSettingsRequest,
  MeetingRecordingPermissionsRequest,
  MeetingRecordingRequest,
  MeetingRecordingSaveRequest,
  MeetingRecordingStartRequest,
  MeetingRecordingStatus,
  MeetingRecordingWindowModeRequest,
  MeetingRecordDeleteRequest,
  MeetingRecordDeleteResult,
  MeetingRecordNameRequest,
  MeetingRecordNameResult,
  MeetingTranscriptionControlRequest,
  MeetingTranscriptionRequest,
  MeetingTranscriptionStatus,
  MeetingTranscriptCopyResult,
  MeetingTranscriptTextRequest,
  MeetingTranscriptTextResult,
  OpenRecordingWindowResult,
  RecordingPermissionsResult,
  RecordingStatusResult,
  TranscriptionStatusResult
} from '../shared/meeting-notes'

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

  /** Reads the workspace's explorer settings (`.maek/explorer-settings.json`). */
  getExplorerSettings: (rootPath: string) => Promise<GetExplorerSettingsResult>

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

  /**
   * Full workspace rescan triggered by the manual refresh button.
   */
  rescanWorkspace: () => Promise<RescanWorkspaceResult>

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
   * Reads the raw source bytes for a supported preview file.
   */
  readPreviewSource: (
    filePath: string,
    preferredFormat?: PreviewFormat
  ) => Promise<ReadPreviewSourceResult>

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

  deleteFile: (filePath: string) => Promise<DeleteFileResult>

  revealFile: (filePath: string) => Promise<import('../shared/types').RevealFileResult>
  copyFile: (sourcePath: string, destDir: string) => Promise<CopyFileResult>

  importFile: (sourcePath: string, destDir: string) => Promise<ImportFileResult>

  readClipboardFilePaths: () => Promise<ReadClipboardFilePathsResult>

  createFile: (filePath: string) => Promise<CreateFileResult>

  createFolder: (folderPath: string) => Promise<CreateFolderResult>

  editorOpenImageDialog: (req: OpenEditorImageDialogRequest) => Promise<OpenEditorImageDialogResult>

  editorReadClipboardSources: () => ReadEditorClipboardSourcesResult

  editorImportNoteImages: (req: ImportNoteImagesRequest) => Promise<ImportNoteImagesResult>

  meetingNotes: {
    getRecordingWindowContext: () => Promise<GetRecordingWindowContextResult>
    openRecordingWindow: (req: MeetingRecordingRequest) => Promise<OpenRecordingWindowResult>
    setRecordingWindowMode: (req: MeetingRecordingWindowModeRequest) => Promise<MeetingNotesResult>
    getRecordingPermissions: (
      req?: MeetingRecordingPermissionsRequest
    ) => Promise<RecordingPermissionsResult>
    requestRecordingPermissions: (
      req?: MeetingRecordingPermissionsRequest
    ) => Promise<RecordingPermissionsResult>
    openRecordingPermissionSettings: (
      req: MeetingRecordingPermissionSettingsRequest
    ) => Promise<MeetingNotesResult>
    importAudio: (req: MeetingRecordingRequest) => Promise<ImportAudioResult>
    startRecording: (req: MeetingRecordingStartRequest) => Promise<RecordingStatusResult>
    pauseRecording: (req: MeetingRecordingControlRequest) => Promise<RecordingStatusResult>
    resumeRecording: (req: MeetingRecordingControlRequest) => Promise<RecordingStatusResult>
    stopRecording: (req: MeetingRecordingControlRequest) => Promise<RecordingStatusResult>
    saveRecording: (req: MeetingRecordingSaveRequest) => Promise<RecordingStatusResult>
    failRecording: (req: MeetingRecordingFailRequest) => Promise<RecordingStatusResult>
    getRecordingStatus: (req: MeetingRecordingRequest) => Promise<RecordingStatusResult>
    getRecordingAudioSource: (
      req: MeetingRecordingAudioSourceRequest
    ) => Promise<MeetingRecordingAudioSourceResult>
    updateRecordName: (req: MeetingRecordNameRequest) => Promise<MeetingRecordNameResult>
    deleteRecord: (req: MeetingRecordDeleteRequest) => Promise<MeetingRecordDeleteResult>
    getArtifactSummary: (req: MeetingRecordingRequest) => Promise<MeetingArtifactSummaryResult>
    getTranscriptText: (req: MeetingTranscriptTextRequest) => Promise<MeetingTranscriptTextResult>
    copyTranscriptText: (req: MeetingTranscriptTextRequest) => Promise<MeetingTranscriptCopyResult>
    getTranscriptionStatus: (req: MeetingTranscriptionRequest) => Promise<TranscriptionStatusResult>
    startTranscription: (req: MeetingTranscriptionRequest) => Promise<TranscriptionStatusResult>
    cancelTranscription: (
      req: MeetingTranscriptionControlRequest
    ) => Promise<TranscriptionStatusResult>
    getModelCatalog: () => Promise<MeetingModelCatalogResult>
    getModelStatuses: () => Promise<MeetingModelStatusesResult>
    getModelStatus: (req: MeetingModelDownloadRequest) => Promise<MeetingModelStatusResult>
    downloadModel: (req: MeetingModelDownloadRequest) => Promise<MeetingModelStatusResult>
    cancelModelDownload: (req: MeetingModelDownloadRequest) => Promise<MeetingModelStatusResult>
    removeModel: (req: MeetingModelRemoveRequest) => Promise<MeetingModelStatusResult>
    openModelDirectory: () => Promise<MeetingNotesResult>
    onRecordingStatusChanged: (callback: (status: MeetingRecordingStatus) => void) => () => void
    onTranscriptionStatusChanged: (
      callback: (status: MeetingTranscriptionStatus) => void
    ) => () => void
    onModelStatusChanged: (callback: (status: MeetingModelStatus) => void) => () => void
  }

  // Settings - App Settings
  getAppSettings: () => Promise<GetAppSettingsResult>
  setAppSettings: (settings: Partial<AppSettingsData>) => Promise<SetAppSettingsResult>
  getAgentSkills: () => Promise<GetAgentSkillsResult>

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
  onDatabaseRegistryChanged: (callback: (payload: { workspacePath: string }) => void) => () => void

  // Onboarding
  getOnboardingSeen: () => Promise<GetOnboardingSeenResult>
  setOnboardingSeen: () => Promise<SetOnboardingSeenResult>
}

declare global {
  interface Window {
    electron: ElectronAPI
    api: MaekAPI
  }
}

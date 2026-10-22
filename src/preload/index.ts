import type { CsvWriteRequest, CsvWriteResult } from '../shared/types'
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import { IPC_CHANNELS } from '../shared/constants'
import { MEETING_NOTES_IPC_CHANNELS } from '../shared/meeting-notes'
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
  SetUpdateStateRequest,
  SetUpdateStateResult,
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
  WatchScope,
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

  /** Reads the workspace's explorer settings (`.maek/explorer-settings.json`). */
  getExplorerSettings: (rootPath: string): Promise<GetExplorerSettingsResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.EXPLORER_GET_SETTINGS, { rootPath }),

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

  /**
   * Full rescan of the active workspace (manual refresh button).
   */
  rescanWorkspace: (): Promise<RescanWorkspaceResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FS_RESCAN_WORKSPACE),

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
   * Reads the raw source bytes for a supported preview file.
   */
  readPreviewSource: (
    filePath: string,
    preferredFormat?: PreviewFormat
  ): Promise<ReadPreviewSourceResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_READ_PREVIEW_SOURCE, { filePath, preferredFormat }),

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

  deleteFile: (filePath: string): Promise<DeleteFileResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.FILE_DELETE, { filePath }),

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

  meetingNotes: {
    getRecordingWindowContext: (): Promise<GetRecordingWindowContextResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.GET_RECORDING_WINDOW_CONTEXT),

    openRecordingWindow: (req: MeetingRecordingRequest): Promise<OpenRecordingWindowResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.OPEN_RECORDING_WINDOW, req),

    setRecordingWindowMode: (req: MeetingRecordingWindowModeRequest): Promise<MeetingNotesResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.SET_RECORDING_WINDOW_MODE, req),

    getRecordingPermissions: (
      req?: MeetingRecordingPermissionsRequest
    ): Promise<RecordingPermissionsResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.GET_RECORDING_PERMISSIONS, req),

    requestRecordingPermissions: (
      req?: MeetingRecordingPermissionsRequest
    ): Promise<RecordingPermissionsResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.REQUEST_RECORDING_PERMISSIONS, req),

    openRecordingPermissionSettings: (
      req: MeetingRecordingPermissionSettingsRequest
    ): Promise<MeetingNotesResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.OPEN_RECORDING_PERMISSION_SETTINGS, req),

    importAudio: (req: MeetingRecordingRequest): Promise<ImportAudioResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.IMPORT_AUDIO, req),

    startRecording: (req: MeetingRecordingStartRequest): Promise<RecordingStatusResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.START_RECORDING, req),

    pauseRecording: (req: MeetingRecordingControlRequest): Promise<RecordingStatusResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.PAUSE_RECORDING, req),

    resumeRecording: (req: MeetingRecordingControlRequest): Promise<RecordingStatusResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.RESUME_RECORDING, req),

    stopRecording: (req: MeetingRecordingControlRequest): Promise<RecordingStatusResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.STOP_RECORDING, req),

    saveRecording: (req: MeetingRecordingSaveRequest): Promise<RecordingStatusResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.SAVE_RECORDING, req),

    failRecording: (req: MeetingRecordingFailRequest): Promise<RecordingStatusResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.FAIL_RECORDING, req),

    getRecordingStatus: (req: MeetingRecordingRequest): Promise<RecordingStatusResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.GET_RECORDING_STATUS, req),

    getRecordingAudioSource: (
      req: MeetingRecordingAudioSourceRequest
    ): Promise<MeetingRecordingAudioSourceResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.GET_RECORDING_AUDIO_SOURCE, req),

    updateRecordName: (req: MeetingRecordNameRequest): Promise<MeetingRecordNameResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.UPDATE_RECORD_NAME, req),

    deleteRecord: (req: MeetingRecordDeleteRequest): Promise<MeetingRecordDeleteResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.DELETE_RECORD, req),

    getArtifactSummary: (req: MeetingRecordingRequest): Promise<MeetingArtifactSummaryResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.GET_ARTIFACT_SUMMARY, req),

    getTranscriptText: (req: MeetingTranscriptTextRequest): Promise<MeetingTranscriptTextResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.GET_TRANSCRIPT_TEXT, req),

    copyTranscriptText: (req: MeetingTranscriptTextRequest): Promise<MeetingTranscriptCopyResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.COPY_TRANSCRIPT_TEXT, req),

    getTranscriptionStatus: (
      req: MeetingTranscriptionRequest
    ): Promise<TranscriptionStatusResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.GET_TRANSCRIPTION_STATUS, req),

    startTranscription: (req: MeetingTranscriptionRequest): Promise<TranscriptionStatusResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.START_TRANSCRIPTION, req),

    cancelTranscription: (
      req: MeetingTranscriptionControlRequest
    ): Promise<TranscriptionStatusResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.CANCEL_TRANSCRIPTION, req),

    getModelCatalog: (): Promise<MeetingModelCatalogResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.GET_MODEL_CATALOG),

    getModelStatuses: (): Promise<MeetingModelStatusesResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.GET_MODEL_STATUSES),

    getModelStatus: (req: MeetingModelDownloadRequest): Promise<MeetingModelStatusResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.GET_MODEL_STATUS, req),

    downloadModel: (req: MeetingModelDownloadRequest): Promise<MeetingModelStatusResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.DOWNLOAD_MODEL, req),

    cancelModelDownload: (req: MeetingModelDownloadRequest): Promise<MeetingModelStatusResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.CANCEL_MODEL_DOWNLOAD, req),

    removeModel: (req: MeetingModelRemoveRequest): Promise<MeetingModelStatusResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.REMOVE_MODEL, req),

    openModelDirectory: (): Promise<MeetingNotesResult> =>
      ipcRenderer.invoke(MEETING_NOTES_IPC_CHANNELS.OPEN_MODEL_DIRECTORY),

    onRecordingStatusChanged: (
      callback: (status: MeetingRecordingStatus) => void
    ): (() => void) => {
      const handler = (_: Electron.IpcRendererEvent, status: MeetingRecordingStatus): void =>
        callback(status)
      ipcRenderer.on(MEETING_NOTES_IPC_CHANNELS.RECORDING_STATUS_CHANGED, handler)
      return () =>
        ipcRenderer.removeListener(MEETING_NOTES_IPC_CHANNELS.RECORDING_STATUS_CHANGED, handler)
    },

    onTranscriptionStatusChanged: (
      callback: (status: MeetingTranscriptionStatus) => void
    ): (() => void) => {
      const handler = (_: Electron.IpcRendererEvent, status: MeetingTranscriptionStatus): void =>
        callback(status)
      ipcRenderer.on(MEETING_NOTES_IPC_CHANNELS.TRANSCRIPTION_STATUS_CHANGED, handler)
      return () =>
        ipcRenderer.removeListener(MEETING_NOTES_IPC_CHANNELS.TRANSCRIPTION_STATUS_CHANGED, handler)
    },

    onModelStatusChanged: (callback: (status: MeetingModelStatus) => void): (() => void) => {
      const handler = (_: Electron.IpcRendererEvent, status: MeetingModelStatus): void =>
        callback(status)
      ipcRenderer.on(MEETING_NOTES_IPC_CHANNELS.MODEL_STATUS_CHANGED, handler)
      return () =>
        ipcRenderer.removeListener(MEETING_NOTES_IPC_CHANNELS.MODEL_STATUS_CHANGED, handler)
    }
  },

  // Settings - App Settings
  getAppSettings: (): Promise<GetAppSettingsResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET_APP_SETTINGS),

  setAppSettings: (settings: Partial<AppSettingsData>): Promise<SetAppSettingsResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_SET_APP_SETTINGS, settings),

  getAgentSkills: (): Promise<GetAgentSkillsResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET_AGENT_SKILLS),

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

  getFilePathForDrop: (file: File): string => webUtils.getPathForFile(file),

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
    ipcRenderer.invoke(IPC_CHANNELS.ONBOARDING_SET_SEEN)
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}

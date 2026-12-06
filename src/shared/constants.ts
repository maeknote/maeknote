// IPC Channel Names - Single Source of Truth
// Both Main and Renderer processes should import from here

export const MEDIA_PROTOCOL = 'maek-media'

export const IPC_CHANNELS = {
  NATIVE_REGISTER_FILE: 'native:register-file',
  NATIVE_PASTE: 'native:paste',
  UI_RESTORE_CSV_VIEW: 'ui:restore-csv-view',
  CSV_WRITE: 'csv:write',
  OPEN_DIRECTORY: 'dialog:openDirectory',
  PICK_DIRECTORY: 'dialog:pickDirectory',
  // Session management
  SESSION_GET_LAST_WORKSPACE: 'session:getLastWorkspace',
  SESSION_SET_LAST_WORKSPACE: 'session:setLastWorkspace',
  WINDOW_GET_LAUNCH_CONTEXT: 'window:getLaunchContext',
  WINDOW_SET_WORKSPACE_CONTEXT: 'window:setWorkspaceContext',
  WINDOW_SET_PINCH_ZOOM_ENABLED: 'window:setPinchZoomEnabled',
  WINDOW_OPEN_WORKSPACE_IN_NEW_WINDOW: 'window:openWorkspaceInNewWindow',
  WINDOW_OPEN_PATH_IN_NEW_WINDOW: 'window:openPathInNewWindow',
  WINDOW_OPEN_EXTERNAL_URL: 'window:openExternalUrl',
  // Direct workspace operations (no dialog)
  WORKSPACE_OPEN_PATH: 'workspace:openPath',
  WORKSPACE_CANCEL_OPEN: 'workspace:cancelOpen',
  // Main → renderer: entries found so far by an `openWorkspacePath` scan.
  DATABASE_SYNC_PROGRESS: 'database:syncProgress',
  WORKSPACE_SCAN_PROGRESS: 'workspace:scanProgress',
  EXPLORER_GET_SETTINGS: 'explorer:getSettings',
  EXPLORER_SET_SETTINGS: 'explorer:setSettings',
  EXPLORER_LIST_HIDDEN: 'explorer:listHidden',
  WORKSPACE_GET_BOOTSTRAP_STATE: 'workspace:getBootstrapState',
  WORKSPACE_CREATE_INITIAL: 'workspace:createInitial',
  // File watcher
  FILE_CHANGES: 'fs:changes',
  WATCH_START: 'fs:watch:start',
  WATCH_UPDATE_SCOPE: 'fs:watch:updateScope',
  WATCH_STOP: 'fs:watch:stop',
  // Manual / partial rescan (orphan recovery + user refresh)
  FS_RESCAN_DIRECTORY: 'fs:rescan:directory',
  FS_RESCAN_WORKSPACE: 'fs:rescan:workspace',
  FS_RECONCILE_DIRECTORIES: 'fs:reconcile:directories',
  // Reads one folder's whole subtree: loads a folder kept unread until opened.
  FS_SCAN_FOLDER: 'fs:scan:folder',
  FS_STAT_BATCH: 'fs:stat:batch',
  FS_PATHS_EXIST: 'fs:paths:exist',
  WATCH_STATUS: 'fs:watch:status',
  // File content change (external modification)
  FILE_CONTENT_CHANGED: 'fs:file:contentChanged',
  // File operations
  FILE_MOVE: 'fs:file:move',
  FILE_READ: 'fs:file:read',
  FILE_GET_VIEW_KIND: 'fs:file:getViewKind',
  FILE_READ_PREVIEW_SOURCE: 'fs:file:readPreviewSource',
  MEDIA_OPEN_STREAM: 'media:openStream',
  MEDIA_CLOSE_STREAM: 'media:closeStream',
  // HTML page runtime (mounts are created by FILE_READ_PREVIEW_SOURCE)
  CUSTOM_PAGE_OPEN_BROWSER: 'customPage:openBrowser',
  CUSTOM_PAGE_STOP_BROWSER: 'customPage:stopBrowser',
  CUSTOM_PAGE_UNMOUNT: 'customPage:unmount',
  CUSTOM_PAGE_STATE: 'customPage:state',
  CUSTOM_PAGE_DECIDE: 'customPage:decide',
  CUSTOM_PAGE_SET_GRANT: 'customPage:setGrant',
  CUSTOM_PAGE_IS_SELF_SAVE: 'customPage:isSelfSave',
  CUSTOM_PAGE_PERMISSION: 'customPage:permission',
  CUSTOM_PAGE_GRANT: 'customPage:grant',
  CUSTOM_PAGE_OPEN_FILE: 'customPage:openFile',
  FILE_OPEN_IN_DEFAULT_APP: 'fs:file:openInDefaultApp',
  FILE_WRITE: 'fs:file:write',
  FILE_RESTORE_SNAPSHOT: 'file:restore-snapshot',
  FILE_DISCARD_SNAPSHOTS: 'file:discard-snapshots',
  FILE_VALIDATE_UNDO: 'file:validate-undo',
  FILE_DELETE: 'fs:file:delete',
  FILE_COPY: 'fs:file:copy',
  FILE_REVEAL: 'fs:file:reveal',
  FILE_IMPORT: 'fs:file:import',
  CLIPBOARD_READ_FILE_PATHS: 'clipboard:readFilePaths',
  FILE_CREATE: 'fs:file:create',
  FOLDER_CREATE: 'fs:folder:create',
  EDITOR_OPEN_IMAGE_DIALOG: 'editor:openImageDialog',
  EDITOR_READ_CLIPBOARD_SOURCES: 'editor:readClipboardSources',
  EDITOR_IMPORT_NOTE_IMAGES: 'editor:importNoteImages',
  // Settings - App Settings
  SETTINGS_GET_APP_SETTINGS: 'settings:getAppSettings',
  SETTINGS_SET_APP_SETTINGS: 'settings:setAppSettings',
  // Agent skills (bundled skill installer)
  AGENT_SKILLS_GET_STATUS: 'agentSkills:getStatus',
  AGENT_SKILLS_INSTALL: 'agentSkills:install',
  AGENT_SKILLS_UNINSTALL: 'agentSkills:uninstall',
  AGENT_SKILLS_GET_PROMPT: 'agentSkills:getPrompt',
  AGENT_SKILLS_GET_SOURCE: 'agentSkills:getSource',
  AGENT_SKILLS_REVEAL: 'agentSkills:reveal',
  // Settings - Workspace Folders (legacy)
  SETTINGS_GET_WORKSPACE_FOLDERS: 'settings:getWorkspaceFolders',
  SETTINGS_ADD_WORKSPACE_FOLDER: 'settings:addWorkspaceFolder',
  SETTINGS_REMOVE_WORKSPACE_FOLDER: 'settings:removeWorkspaceFolder',
  // .maek folder management
  MAEK_INIT: 'maek:init',
  // Workspace registry
  WORKSPACE_GET_ALL: 'workspace:getAll',
  WORKSPACE_REGISTER: 'workspace:register',
  WORKSPACE_UNREGISTER: 'workspace:unregister',
  // Tab session persistence
  TABS_SAVE_SESSION: 'tabs:session:save',
  TABS_LOAD_SESSION: 'tabs:session:load',
  TAB_SESSION_GET_ROLE: 'tabs:session:getRole',
  TAB_SESSION_ROLE_CHANGED: 'tabs:session:roleChanged',
  // Recent files (search recency)
  RECENT_FILES_SAVE: 'search:recentFiles:save',
  RECENT_FILES_LOAD: 'search:recentFiles:load',
  RECENT_FILES_APPLY: 'search:recentFiles:apply',
  // Per-note editor UI state (.maek/editor-state.json)
  EDITOR_STATE_LOAD: 'maek:editorState:load',
  EDITOR_STATE_PATCH: 'maek:editorState:patch',
  EDITOR_STATE_CHANGED: 'maek:editorState:changed',
  // Folder appearance (.maek/folder-appearance.json)
  FOLDER_APPEARANCE_SAVE: 'explorer:folderAppearance:save',
  FOLDER_APPEARANCE_LOAD: 'explorer:folderAppearance:load',
  // Sidebar favorites (.maek/favorites.json)
  FAVORITES_SAVE: 'explorer:favorites:save',
  FAVORITES_LOAD: 'explorer:favorites:load',
  // App version
  GET_APP_VERSION: 'app:getVersion',
  // Auto-update events (main → renderer)
  UPDATE_AVAILABLE: 'update:available',
  UPDATE_DOWNLOADED: 'update:downloaded',
  UPDATE_STATE_CHANGED: 'update:state:changed',
  UPDATE_NOT_AVAILABLE: 'update:not-available',
  // Manual update check (renderer → main)
  UPDATE_CHECK: 'update:check',
  UPDATE_STATE_GET: 'update:state:get',
  UPDATE_STATE_SET: 'update:state:set',
  UPDATE_INSTALL_NOW: 'update:installNow',
  // Database feature
  DB_CREATE: 'database:create',
  DB_DELETE: 'database:delete',
  DB_ENSURE_WORKSPACE: 'database:ensureWorkspace',
  DB_GET_ALL: 'database:getAll',
  DB_UPDATE_SCHEMA: 'database:updateSchema',
  DB_GET_ROWS: 'database:getRows',
  DB_ADD_ROW: 'database:addRow',
  DB_UPDATE_CELL: 'database:updateCell',
  DB_DELETE_ROW: 'database:deleteRow',
  DB_SYNC: 'database:sync',
  DB_RENAME: 'database:rename',
  DB_INSERT_ROW: 'database:insertRow',
  DB_REORDER_ROWS: 'database:reorderRows',
  DB_RENAME_ROW: 'database:renameRow',
  DB_UPDATE_VIEW_TYPE: 'database:updateViewType',
  DB_SET_ACTIVE_VIEW: 'database:setActiveView',
  DB_CREATE_VIEW: 'database:createView',
  DB_UPDATE_VIEW: 'database:updateView',
  DB_DELETE_VIEW: 'database:deleteView',
  DB_APPLY_KANBAN_DROP: 'database:applyKanbanDrop',
  DB_ROWS_CHANGED: 'database:rowsChanged',
  DB_REGISTRY_CHANGED: 'database:registryChanged',
  // Backlinks (index of links between notes)
  BACKLINKS_GET: 'backlinks:get',
  BACKLINKS_REBUILD: 'backlinks:rebuild',
  BACKLINKS_CHANGED: 'backlinks:changed',
  // Main → renderer: the index is being brought in line with disk (reconcile).
  BACKLINKS_STATUS: 'backlinks:status',
  // Onboarding
  ONBOARDING_GET_SEEN: 'onboarding:getSeen',
  ONBOARDING_SET_SEEN: 'onboarding:setSeen',
  // Diagnostics (renderer → main). Bounded, redacted JSONL whiteout log.
  DIAGNOSTICS_RECORD: 'diagnostics:record',
  XLSX_READ_PREVIEW: 'xlsx:read-preview',
  XLSX_CANCEL_PREVIEW: 'xlsx:cancel-preview'
} as const

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]

// IPC Channel Names - Single Source of Truth
// Both Main and Renderer processes should import from here

export const IPC_CHANNELS = {
  OPEN_DIRECTORY: 'dialog:openDirectory',
  // Session management
  SESSION_GET_LAST_WORKSPACE: 'session:getLastWorkspace',
  SESSION_SET_LAST_WORKSPACE: 'session:setLastWorkspace',
  // Direct workspace operations (no dialog)
  WORKSPACE_OPEN_PATH: 'workspace:openPath',
  // File watcher
  FILE_CHANGES: 'fs:changes',
  WATCH_START: 'fs:watch:start',
  WATCH_STOP: 'fs:watch:stop',
  // File operations
  FILE_MOVE: 'fs:file:move',
  FILE_READ: 'fs:file:read',
  FILE_WRITE: 'fs:file:write',
  FILE_DELETE: 'fs:file:delete',
  FILE_COPY: 'fs:file:copy',
  FILE_CREATE: 'fs:file:create',
  FOLDER_CREATE: 'fs:folder:create',
  // Settings
  SETTINGS_GET_API_KEYS: 'settings:getApiKeys',
  SETTINGS_SET_API_KEY: 'settings:setApiKey',
  SETTINGS_DELETE_API_KEY: 'settings:deleteApiKey',
} as const

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]

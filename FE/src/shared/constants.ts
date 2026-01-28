// IPC Channel Names - Single Source of Truth
// Both Main and Renderer processes should import from here

export const IPC_CHANNELS = {
  OPEN_DIRECTORY: 'dialog:openDirectory',
  // Session management
  SESSION_GET_LAST_WORKSPACE: 'session:getLastWorkspace',
  SESSION_SET_LAST_WORKSPACE: 'session:setLastWorkspace',
  // Direct workspace operations (no dialog)
  WORKSPACE_OPEN_PATH: 'workspace:openPath',
} as const

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]

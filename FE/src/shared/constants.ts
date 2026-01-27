// IPC Channel Names - Single Source of Truth
// Both Main and Renderer processes should import from here

export const IPC_CHANNELS = {
  OPEN_DIRECTORY: 'dialog:openDirectory',
} as const

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]

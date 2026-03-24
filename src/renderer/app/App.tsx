import type { ReactElement } from 'react'
import { MainLayout } from '../layouts/MainLayout'
import { Explorer, WorkspaceStartupGate } from '../features/explorer'
import { Editor } from '../features/editor'
import { ChatPanel } from '../features/chat'
import { ToastProvider, ToastContainer } from '../shared/components'
import { SettingsModal, useInitializeSettings } from '../features/settings'
import { UpdateBanner } from '../features/updater'

function App(): ReactElement {
  // Load settings from electron-store on startup
  useInitializeSettings()

  return (
    <ToastProvider>
      <MainLayout explorer={<Explorer />} editor={<Editor />} chatPanel={<ChatPanel />} />
      <WorkspaceStartupGate />
      <SettingsModal />
      <UpdateBanner />
      <ToastContainer />
    </ToastProvider>
  )
}

export default App

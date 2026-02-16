import { MainLayout } from '../layouts/MainLayout'
import { Explorer } from '../features/explorer'
import { Editor } from '../features/editor'
import { ChatPanel } from '../features/chat'
import { ToastProvider, ToastContainer } from '../shared/components'
import { SettingsModal, useInitializeSettings } from '../features/settings'
import { DesignDashboard } from '@design-dashboard'
import { DevDashboard } from '@dev-dashboard'

function App() {
  // Load settings from electron-store on startup
  useInitializeSettings()

  return (
    <ToastProvider>
      <MainLayout explorer={<Explorer />} editor={<Editor />} chatPanel={<ChatPanel />} />
      <SettingsModal />
      <DesignDashboard />
      <DevDashboard />
      <ToastContainer />
    </ToastProvider>
  )
}

export default App


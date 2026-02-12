import { MainLayout } from '../layouts/MainLayout'
import { Explorer } from '../features/explorer'
import { Editor } from '../features/editor'
import { ChatPanel } from '../features/chat'
import { ToastProvider, ToastContainer } from '../shared/components'
import { SettingsModal, useInitializeSettings } from '../features/settings'

function App() {
  // Load settings from electron-store on startup
  useInitializeSettings()

  return (
    <ToastProvider>
      <MainLayout explorer={<Explorer />} editor={<Editor />} chatPanel={<ChatPanel />} />
      <SettingsModal />
      <ToastContainer />
    </ToastProvider>
  )
}

export default App


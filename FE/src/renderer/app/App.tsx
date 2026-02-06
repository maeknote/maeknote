import { MainLayout } from '../layouts/MainLayout'
import { Explorer } from '../features/explorer'
import { Editor } from '../features/editor'
import { ChatPanel } from '../features/chat'
import { ToastProvider, ToastContainer } from '../shared/components'
import { SettingsModal } from '../features/settings'

function App() {
  return (
    <ToastProvider>
      <MainLayout explorer={<Explorer />} editor={<Editor />} chatPanel={<ChatPanel />} />
      <SettingsModal />
      <ToastContainer />
    </ToastProvider>
  )
}

export default App


import { MainLayout } from '../layouts/MainLayout'
import { Explorer } from '../features/explorer'
import { Editor } from '../features/editor'
import { ChatPanel } from '../features/chat'
import { ToastProvider, ToastContainer } from '../components/Toast'

function App() {
  return (
    <ToastProvider>
      <MainLayout explorer={<Explorer />} editor={<Editor />} chatPanel={<ChatPanel />} />
      <ToastContainer />
    </ToastProvider>
  )
}

export default App


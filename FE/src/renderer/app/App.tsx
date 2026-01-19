import { MainLayout } from '../layouts/MainLayout'
import { Explorer } from '../features/explorer'
import { Editor } from '../features/editor'
import { ChatPanel } from '../features/chat'

function App() {
  return (
    <MainLayout explorer={<Explorer />} editor={<Editor />} chatPanel={<ChatPanel />} />
  )
}

export default App


import { Header } from './components/Header'
import { MessageList } from './components/MessageList'
import { InputDeck } from './components/InputDeck'
import './styles/chat.css'

export function ChatPanel() {
  return (
    <div className="h-full flex flex-col">
      <Header />
      <MessageList />
      <InputDeck />
    </div>
  )
}

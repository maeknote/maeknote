import { useEffect } from 'react'
import { Header } from './components/Header'
import { MessageList } from './components/MessageList'
import { InputDeck } from './components/InputDeck'
import { useSessionStore } from './stores/sessionStore'
import './styles/chat.css'

export function ChatPanel() {
  // Load sessions from SQLite on mount
  useEffect(() => {
    const store = useSessionStore.getState()
    if (!store.isLoaded) {
      store.loadSessions()
    }
  }, [])

  return (
    <div className="h-full flex flex-col">
      <Header />
      <MessageList />
      <InputDeck />
    </div>
  )
}

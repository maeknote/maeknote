import { useEffect, type ReactElement } from 'react'
import { MessageList } from './components/MessageList'
import { InputDeck } from './components/InputDeck'
import { useSessionStore } from './stores/sessionStore'
import './styles/chat.css'

export function ChatPanel(): ReactElement {
  // Load sessions from SQLite on mount
  useEffect(() => {
    const store = useSessionStore.getState()
    if (!store.isLoaded) {
      store.loadSessions()
    }
  }, [])

  return (
    <>
      <MessageList />
      <InputDeck />
    </>
  )
}

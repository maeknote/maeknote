import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type { Session } from '../types'
import { MOCK_SESSIONS } from '../mocks'

interface SessionState {
  sessions: Session[]
  activeSessionId: string | null
  searchQuery: string

  // Actions
  createSession: () => void
  setActiveSession: (id: string) => void
  deleteSession: (id: string) => void
  updateTitle: (id: string, title: string) => void
  setSearchQuery: (query: string) => void
}

export const useSessionStore = create<SessionState>()(
  subscribeWithSelector((set) => ({
    sessions: MOCK_SESSIONS,
    activeSessionId: null,
    searchQuery: '',

    createSession: () => {
      const session: Session = {
        id: crypto.randomUUID(),
        title: 'New Chat',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }
      set((s) => ({
        sessions: [session, ...s.sessions],
        activeSessionId: session.id,
      }))
    },

    setActiveSession: (id) => set({ activeSessionId: id }),

    deleteSession: (id) => {
      set((s) => ({
        sessions: s.sessions.filter((sess) => sess.id !== id),
        activeSessionId: s.activeSessionId === id ? null : s.activeSessionId,
      }))
    },

    updateTitle: (id, title) => {
      set((s) => ({
        sessions: s.sessions.map((sess) =>
          sess.id === id ? { ...sess, title, updatedAt: Date.now() } : sess
        ),
      }))
    },

    setSearchQuery: (query) => set({ searchQuery: query }),
  }))
)

// Selector hooks
export const useSessions = (): Session[] => useSessionStore((s) => s.sessions)
export const useActiveSession = (): Session | null => {
  const sessions = useSessionStore((s) => s.sessions)
  const activeId = useSessionStore((s) => s.activeSessionId)
  return sessions.find((s) => s.id === activeId) ?? null
}
export const useSearchQuery = (): string => useSessionStore((s) => s.searchQuery)

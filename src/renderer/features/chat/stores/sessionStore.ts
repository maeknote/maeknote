import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type { Session } from '../types'

interface SessionState {
  sessions: Session[]
  activeSessionId: string | null
  searchQuery: string
  isLoaded: boolean

  // Actions
  loadSessions: () => Promise<void>
  createSession: () => Promise<string | null>
  setActiveSession: (id: string) => void
  deleteSession: (id: string) => Promise<void>
  updateTitle: (id: string, title: string) => void
  setSearchQuery: (query: string) => void
}

export const useSessionStore = create<SessionState>()(
  subscribeWithSelector((set) => ({
    sessions: [],
    activeSessionId: null,
    searchQuery: '',
    isLoaded: false,

    loadSessions: async () => {
      const result = await window.api.chatGetSessions()
      if (result.success) {
        set({
          sessions: result.sessions.map((s) => ({
            id: s.id,
            title: s.title,
            modelId: s.modelId,
            createdAt: s.createdAt,
            updatedAt: s.updatedAt
          })),
          isLoaded: true
        })
      }
    },

    createSession: async () => {
      const result = await window.api.chatCreateSession()
      if (result.success) {
        const session: Session = {
          id: result.session.id,
          title: result.session.title,
          modelId: result.session.modelId,
          createdAt: result.session.createdAt,
          updatedAt: result.session.updatedAt
        }
        set((s) => ({
          sessions: [session, ...s.sessions],
          activeSessionId: session.id
        }))
        return session.id
      }
      return null
    },

    setActiveSession: (id) => set({ activeSessionId: id }),

    deleteSession: async (id) => {
      const result = await window.api.chatDeleteSession(id)
      if (result.success) {
        set((s) => ({
          sessions: s.sessions.filter((sess) => sess.id !== id),
          activeSessionId: s.activeSessionId === id ? null : s.activeSessionId
        }))
      }
    },

    updateTitle: (id, title) => {
      window.api.chatUpdateSessionTitle(id, title)
      set((s) => ({
        sessions: s.sessions.map((sess) =>
          sess.id === id ? { ...sess, title, updatedAt: Date.now() } : sess
        )
      }))
    },

    setSearchQuery: (query) => set({ searchQuery: query })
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

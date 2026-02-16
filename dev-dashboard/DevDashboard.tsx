import React, { useEffect, useState, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { X, RefreshCw } from 'lucide-react'
import { useDevDashboardOpen, useDevDashboardStore, type DevDashboardTab } from './store'
import { TabBar } from './components/TabBar'
import { ElectronStoreSection } from './sections/ElectronStoreSection'
import { SqliteSection } from './sections/SqliteSection'

interface StoreData {
  lastWorkspace: { valid: boolean; path: string | null } | null
  apiKeys: Record<string, string> | null
  appSettings: Record<string, unknown> | null
  workspaces: unknown[] | null
}

interface ChatSession {
  id: string
  title: string
  modelId: string | null
  createdAt: number
  updatedAt: number
}

interface ChatMessageRecord {
  id: string
  sessionId: string
  role: 'user' | 'assistant' | 'system'
  content: string
  modelId: string | null
  createdAt: number
}

export interface GenericTableData {
  name: string
  columns: string[]
  rows: Record<string, unknown>[]
  total: number
}

const tabs = [
  { id: 'config' as const, label: 'Config' },
  { id: 'sqlite' as const, label: 'SQLite' },
]

export function DevDashboard(): React.ReactPortal | null {
  const isOpen = useDevDashboardOpen()
  const activeTab = useDevDashboardStore((s) => s.activeTab)

  // Config tab state
  const [configData, setConfigData] = useState<StoreData>({
    lastWorkspace: null,
    apiKeys: null,
    appSettings: null,
    workspaces: null,
  })
  const [configLoading, setConfigLoading] = useState(false)
  const [configError, setConfigError] = useState<string | null>(null)

  // SQLite tab state
  const [sessions, setSessions] = useState<ChatSession[] | null>(null)
  const [sqliteLoading, setSqliteLoading] = useState(false)
  const [sqliteError, setSqliteError] = useState<string | null>(null)
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null)
  const [allMessages, setAllMessages] = useState<ChatMessageRecord[] | null>(null)
  const [sessionMessages, setSessionMessages] = useState<ChatMessageRecord[] | null>(null)
  const [messagesLoading, setMessagesLoading] = useState(false)

  const [otherTables, setOtherTables] = useState<GenericTableData[]>([])

  const ROW_LIMIT = 100

  const fetchConfigData = useCallback(async () => {
    setConfigLoading(true)
    setConfigError(null)
    try {
      const [lastWorkspace, apiKeysResult, appSettingsResult, workspacesResult] = await Promise.all([
        window.api.getLastWorkspace(),
        window.api.getApiKeys(),
        window.api.getAppSettings(),
        window.api.getWorkspaces(),
      ])

      setConfigData({
        lastWorkspace,
        apiKeys: apiKeysResult.success ? apiKeysResult.keys : null,
        appSettings: appSettingsResult.success ? (appSettingsResult.settings as unknown as Record<string, unknown>) : null,
        workspaces: workspacesResult.success ? workspacesResult.workspaces : null,
      })
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : 'Failed to fetch store data')
    } finally {
      setConfigLoading(false)
    }
  }, [])

  const KNOWN_TABLES = new Set(['sessions', 'messages'])

  const fetchSqliteData = useCallback(async () => {
    setSqliteLoading(true)
    setSqliteError(null)
    setSelectedSessionId(null)
    setSessionMessages(null)
    setAllMessages(null)
    setOtherTables([])
    try {
      const [sessionsResult, messagesResult, tablesResult] = await Promise.all([
        window.api.chatGetSessions(),
        window.api.chatGetAllMessages(ROW_LIMIT),
        window.api.sqliteGetTables(),
      ])
      if (sessionsResult.success) {
        setSessions(sessionsResult.sessions as ChatSession[])
      } else {
        setSqliteError(sessionsResult.error)
      }
      if (messagesResult.success) {
        setAllMessages(messagesResult.messages as ChatMessageRecord[])
      }

      // Fetch any tables beyond sessions/messages
      if (tablesResult.success) {
        const extras = tablesResult.tables.filter((t) => !KNOWN_TABLES.has(t))
        if (extras.length > 0) {
          const results = await Promise.all(
            extras.map((name) => window.api.sqliteGetTableRows(name, ROW_LIMIT))
          )
          const tables: GenericTableData[] = []
          results.forEach((r, i) => {
            if (r.success) {
              tables.push({ name: extras[i], ...r.data })
            }
          })
          setOtherTables(tables)
        }
      }
    } catch (err) {
      setSqliteError(err instanceof Error ? err.message : 'Failed to fetch SQLite data')
    } finally {
      setSqliteLoading(false)
    }
  }, [ROW_LIMIT])

  const fetchSessionMessages = useCallback(async (sessionId: string) => {
    setMessagesLoading(true)
    setSessionMessages(null)
    try {
      const result = await window.api.chatGetMessages(sessionId)
      if (result.success) {
        setSessionMessages(result.messages as ChatMessageRecord[])
      }
    } catch {
      // silently fail
    } finally {
      setMessagesLoading(false)
    }
  }, [])

  const handleSelectSession = useCallback(
    (id: string | null) => {
      setSelectedSessionId(id)
      if (id) {
        fetchSessionMessages(id)
      } else {
        setSessionMessages(null)
      }
    },
    [fetchSessionMessages],
  )

  const fetchActiveTabData = useCallback(() => {
    if (activeTab === 'config') fetchConfigData()
    else fetchSqliteData()
  }, [activeTab, fetchConfigData, fetchSqliteData])

  // Fetch data for active tab when opened or tab changes (lazy)
  useEffect(() => {
    if (!isOpen) return
    if (activeTab === 'config' && configData.lastWorkspace === null && !configLoading) {
      fetchConfigData()
    } else if (activeTab === 'sqlite' && sessions === null && !sqliteLoading) {
      fetchSqliteData()
    }
  }, [isOpen, activeTab, configData.lastWorkspace, sessions, configLoading, sqliteLoading, fetchConfigData, fetchSqliteData])

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') useDevDashboardStore.getState().closeDashboard()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isOpen])

  if (!isOpen) return null

  const loading = activeTab === 'config' ? configLoading : sqliteLoading

  return createPortal(
    <div className="fixed inset-0 z-50 bg-white overflow-y-auto">
      {/* Top bar */}
      <div className="sticky top-0 z-10 flex items-center justify-between px-8 py-4 bg-white/80 backdrop-blur-md border-b border-black/[0.06]">
        <div className="flex items-center gap-8">
          <div>
            <h1 className="text-lg font-semibold text-neutral-ink">Dev Dashboard</h1>
            <p className="text-xs text-muted-text">Raw Data Inspector</p>
          </div>

          <TabBar<DevDashboardTab>
            tabs={tabs}
            activeTab={activeTab}
            onTabChange={(tab) => useDevDashboardStore.getState().setActiveTab(tab)}
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={fetchActiveTabData}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-muted-text hover:text-neutral-ink hover:bg-black/5 rounded-md transition-colors disabled:opacity-50"
            aria-label="Refresh data"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={() => useDevDashboardStore.getState().closeDashboard()}
            className="flex items-center justify-center w-8 h-8 rounded-full text-muted-text hover:text-neutral-ink hover:bg-black/5 transition-colors"
            aria-label="Close dashboard"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-5xl mx-auto px-8 py-8 flex flex-col gap-8">
        {activeTab === 'config' ? (
          <ElectronStoreSection data={configData} loading={configLoading} error={configError} />
        ) : (
          <SqliteSection
            sessions={sessions}
            allMessages={allMessages}
            sessionMessages={sessionMessages}
            loading={sqliteLoading}
            messagesLoading={messagesLoading}
            error={sqliteError}
            selectedSessionId={selectedSessionId}
            onSelectSession={handleSelectSession}
            otherTables={otherTables}
          />
        )}
      </div>
    </div>,
    document.body,
  )
}

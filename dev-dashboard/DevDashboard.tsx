import React, { useEffect, useState, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { X, RefreshCw } from 'lucide-react'
import { useDevDashboardOpen, useDevDashboardStore } from './store'
import { ElectronStoreSection } from './sections/ElectronStoreSection'
import { SqliteSection } from './sections/SqliteSection'
interface StoreData {
  lastWorkspace: { valid: boolean; path: string | null } | null
  apiKeys: Record<string, string> | null
  appSettings: Record<string, unknown> | null
  workspaces: unknown[] | null
}

export function DevDashboard(): React.ReactPortal | null {
  const isOpen = useDevDashboardOpen()
  const [data, setData] = useState<StoreData>({
    lastWorkspace: null,
    apiKeys: null,
    appSettings: null,
    workspaces: null,
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [lastWorkspace, apiKeysResult, appSettingsResult, workspacesResult] = await Promise.all([
        window.api.getLastWorkspace(),
        window.api.getApiKeys(),
        window.api.getAppSettings(),
        window.api.getWorkspaces(),
      ])

      setData({
        lastWorkspace,
        apiKeys: apiKeysResult.success ? apiKeysResult.keys : null,
        appSettings: appSettingsResult.success ? (appSettingsResult.settings as unknown as Record<string, unknown>) : null,
        workspaces: workspacesResult.success ? workspacesResult.workspaces : null,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch store data')
    } finally {
      setLoading(false)
    }
  }, [])

  // Fetch data when opened
  useEffect(() => {
    if (isOpen) fetchData()
  }, [isOpen, fetchData])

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

  return createPortal(
    <div className="fixed inset-0 z-50 bg-white overflow-y-auto">
      {/* Top bar */}
      <div className="sticky top-0 z-10 flex items-center justify-between px-8 py-4 bg-white/80 backdrop-blur-md border-b border-black/[0.06]">
        <div>
          <h1 className="text-lg font-semibold text-neutral-ink">Dev Dashboard</h1>
          <p className="text-xs text-muted-text">Raw Data Inspector</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={fetchData}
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
      <div className="max-w-3xl mx-auto px-8 py-8 flex flex-col gap-8">
        <ElectronStoreSection data={data} loading={loading} error={error} />
        <SqliteSection />
      </div>
    </div>,
    document.body,
  )
}

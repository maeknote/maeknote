import React from 'react'
import { JsonBlock } from '../components/JsonBlock'

interface StoreData {
  lastWorkspace: { valid: boolean; path: string | null } | null
  apiKeys: Record<string, string> | null
  appSettings: Record<string, unknown> | null
  workspaces: unknown[] | null
}

interface ElectronStoreSectionProps {
  data: StoreData
  loading: boolean
  error: string | null
}

export function ElectronStoreSection({ data, loading, error }: ElectronStoreSectionProps): React.ReactNode {
  if (loading) {
    return (
      <div className="flex items-center justify-center py-12 text-muted-text">
        <p className="text-sm">Loading store data...</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex items-center justify-center py-12">
        <p className="text-sm text-red-500">{error}</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold text-neutral-ink">Electron Store</h2>

      <JsonBlock
        title="lastWorkspacePath"
        data={data.lastWorkspace}
        defaultOpen
      />

      <JsonBlock
        title="apiKeys"
        data={data.apiKeys}
      />

      <JsonBlock
        title="appSettings"
        data={data.appSettings}
        defaultOpen
      />

      <JsonBlock
        title="maekWorkspaces"
        data={data.workspaces}
      />
    </div>
  )
}

import React from 'react'
import { Database } from 'lucide-react'

export function SqliteSection(): React.ReactNode {
  return (
    <div className="border border-black/[0.08] rounded-lg p-8 flex flex-col items-center justify-center text-center">
      <Database className="w-10 h-10 text-muted-text/40 mb-3" />
      <h3 className="text-sm font-medium text-neutral-ink mb-1">SQLite Inspector</h3>
      <p className="text-xs text-muted-text">Coming Soon — Will display raw SQLite tables and queries</p>
    </div>
  )
}

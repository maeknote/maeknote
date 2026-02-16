import React from 'react'

interface Tab<T extends string> {
  id: T
  label: string
}

interface TabBarProps<T extends string> {
  tabs: readonly Tab<T>[]
  activeTab: T
  onTabChange: (tab: T) => void
}

export function TabBar<T extends string>({ tabs, activeTab, onTabChange }: TabBarProps<T>): React.ReactNode {
  return (
    <div className="flex items-center gap-1 rounded-lg bg-black/[0.04] p-1">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onTabChange(tab.id)}
          className={`px-3 py-1.5 text-sm font-medium rounded-md transition-all ${
            activeTab === tab.id
              ? 'bg-white text-neutral-ink shadow-sm'
              : 'text-muted-text hover:text-neutral-ink'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

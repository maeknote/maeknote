import React, { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useDashboardOpen, useDashboardStore } from './store'
import { ColorPaletteSection } from './sections/ColorPaletteSection'
import { TypographySection } from './sections/TypographySection'
import { EffectsSection } from './sections/EffectsSection'
import { ComponentSection } from './sections/ComponentSection'
import { DarkModeSection } from './sections/DarkModeSection'
import { MockupSection } from './sections/MockupSection'

const tabs = [
  { id: 'design-system', label: 'Design System' },
  { id: 'dark-mode', label: 'Dark Mode' }
] as const

export function DesignDashboard(): React.ReactPortal | null {
  const isOpen = useDashboardOpen()
  const activeTab = useDashboardStore((s) => s.activeTab)
  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') useDashboardStore.getState().closeDashboard()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isOpen])

  if (!isOpen) return null

  return createPortal(
    <div className="fixed inset-0 z-50 bg-white overflow-y-auto">
      {/* Top bar */}
      <div className="sticky top-0 z-10 flex items-center justify-between px-8 py-4 bg-white/80 backdrop-blur-md border-b border-black/[0.06]">
        <div className="flex items-center gap-8">
          <div>
            <h1 className="text-lg font-semibold text-neutral-ink">Design Dashboard</h1>
            <p className="text-xs text-muted-text">MAEK-NOTE Design System</p>
          </div>

          {/* Tab Navigation */}
          <div className="flex items-center gap-1 rounded-lg bg-black/[0.04] p-1">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => useDashboardStore.getState().setActiveTab(tab.id)}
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
        </div>

        <button
          onClick={() => useDashboardStore.getState().closeDashboard()}
          className="flex items-center justify-center w-8 h-8 rounded-full text-muted-text hover:text-neutral-ink hover:bg-black/5 transition-colors"
          aria-label="Close dashboard"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Content */}
      {activeTab === 'design-system' ? (
        <div className="max-w-5xl mx-auto px-8 py-8 flex flex-col gap-8">
          <ColorPaletteSection />
          <TypographySection />
          <EffectsSection />
          <ComponentSection />
          <MockupSection />
        </div>
      ) : (
        <DarkModeSection />
      )}
    </div>,
    document.body
  )
}

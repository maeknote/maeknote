import React from 'react'
import { effects } from '@renderer/shared/design'
import { SectionCard } from '../components/SectionCard'

export function EffectsSection(): React.ReactNode {
  return (
    <SectionCard title="Effects" description="Border radius, shadows, glass, and transitions">
      <div className="flex flex-col gap-8">
        {/* Border Radius */}
        <div>
          <h3 className="text-sm font-medium text-neutral-ink mb-3">Border Radius</h3>
          <div className="flex flex-wrap gap-4">
            {Object.entries(effects.radius).map(([name, value]) => (
              <div key={name} className="flex flex-col items-center gap-2">
                <div
                  className="w-16 h-16 bg-maek-red/15 border-2 border-maek-red/40"
                  style={{ borderRadius: value }}
                />
                <div className="text-center">
                  <p className="text-xs font-medium text-neutral-ink">{name}</p>
                  <p className="text-[10px] font-mono text-muted-text">{value}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Shadows */}
        <div>
          <h3 className="text-sm font-medium text-neutral-ink mb-3">Shadows</h3>
          <div className="flex flex-wrap gap-5">
            {Object.entries(effects.shadow).map(([name, value]) => (
              <div key={name} className="flex flex-col items-center gap-2">
                <div className="w-20 h-20 rounded-xl bg-white" style={{ boxShadow: value }} />
                <p className="text-xs font-medium text-neutral-ink">{name}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Glass Effect */}
        <div>
          <h3 className="text-sm font-medium text-neutral-ink mb-3">Glass Effect</h3>
          <div className="relative h-32 rounded-xl overflow-hidden">
            {/* Colorful background to show glass effect */}
            <div className="absolute inset-0 bg-gradient-to-br from-maek-red/30 via-blue-300/30 to-green-300/30" />
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="glass-surface px-8 py-4">
                <p className="text-sm font-medium text-neutral-ink">.glass-surface</p>
                <p className="text-xs text-muted-text mt-1">
                  backdrop-filter: blur(28px) saturate(2)
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Transitions */}
        <div>
          <h3 className="text-sm font-medium text-neutral-ink mb-3">Transitions</h3>
          <div className="flex flex-wrap gap-4">
            {Object.entries(effects.transition)
              .filter(([name]) => name !== 'none')
              .map(([name, value]) => (
                <div
                  key={name}
                  className="group px-5 py-3 rounded-lg border border-black/[0.06] bg-white cursor-pointer hover:bg-maek-red hover:text-white hover:border-maek-red"
                  style={{ transition: `all ${value}` }}
                >
                  <p className="text-xs font-medium">{name}</p>
                  <p className="text-[10px] font-mono text-muted-text group-hover:text-white/70">
                    {value}
                  </p>
                </div>
              ))}
          </div>
        </div>
      </div>
    </SectionCard>
  )
}

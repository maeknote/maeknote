import React from 'react'
import { typography } from '@renderer/shared/design'
import { SectionCard } from '../components/SectionCard'

export function TypographySection(): React.ReactNode {
  return (
    <SectionCard title="Typography" description="Font families, sizes, weights, and heading styles">
      <div className="flex flex-col gap-8">
        {/* Font Families */}
        <div>
          <h3 className="text-sm font-medium text-neutral-ink mb-3">Font Families</h3>
          <div className="flex flex-col gap-3">
            <div className="p-4 rounded-lg bg-fog-grey">
              <p className="text-xs text-muted-text mb-1 font-mono">sans</p>
              <p
                style={{ fontFamily: typography.fontFamily.sans.join(', ') }}
                className="text-base text-neutral-ink"
              >
                The quick brown fox jumps over the lazy dog — 0123456789
              </p>
            </div>
            <div className="p-4 rounded-lg bg-fog-grey">
              <p className="text-xs text-muted-text mb-1 font-mono">mono</p>
              <p
                style={{ fontFamily: typography.fontFamily.mono.join(', ') }}
                className="text-base text-neutral-ink"
              >
                The quick brown fox jumps over the lazy dog — 0123456789
              </p>
            </div>
          </div>
        </div>

        {/* Font Sizes */}
        <div>
          <h3 className="text-sm font-medium text-neutral-ink mb-3">Font Sizes</h3>
          <div className="flex flex-col gap-2">
            {Object.entries(typography.fontSize).map(([name, size]) => (
              <div key={name} className="flex items-baseline gap-4">
                <span className="text-xs font-mono text-muted-text w-12 shrink-0">{name}</span>
                <span className="text-xs font-mono text-muted-text w-16 shrink-0">{size}</span>
                <span style={{ fontSize: size }} className="text-neutral-ink">
                  Design System
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Font Weights */}
        <div>
          <h3 className="text-sm font-medium text-neutral-ink mb-3">Font Weights</h3>
          <div className="flex flex-col gap-2">
            {Object.entries(typography.fontWeight).map(([name, weight]) => (
              <div key={name} className="flex items-baseline gap-4">
                <span className="text-xs font-mono text-muted-text w-20 shrink-0">{name}</span>
                <span className="text-xs font-mono text-muted-text w-10 shrink-0">{weight}</span>
                <span style={{ fontWeight: Number(weight) }} className="text-base text-neutral-ink">
                  The quick brown fox jumps over the lazy dog
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Heading Styles */}
        <div>
          <h3 className="text-sm font-medium text-neutral-ink mb-3">Heading Styles</h3>
          <div className="flex flex-col gap-3 p-4 rounded-lg bg-fog-grey">
            {Object.entries(typography.heading).map(([tag, style]) => (
              <div key={tag} className="flex items-baseline gap-4">
                <span className="text-xs font-mono text-muted-text w-8 shrink-0">{tag}</span>
                <span
                  style={{
                    fontSize: style.fontSize,
                    fontWeight: Number(style.fontWeight)
                  }}
                  className="text-neutral-ink"
                >
                  Heading {tag.replace('h', '')}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </SectionCard>
  )
}

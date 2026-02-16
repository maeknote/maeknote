import React from 'react'
import { colors } from '@renderer/shared/design'
import { SectionCard } from '../components/SectionCard'

interface SwatchProps {
  name: string
  value: string
}

function Swatch({ name, value }: SwatchProps): React.ReactNode {
  const isLight =
    value === '#FFFFFF' || value === '#ffffff' || value.startsWith('rgba(0') || value === '#F9F9F8'

  return (
    <div className="flex flex-col items-center gap-2">
      <div
        className="w-16 h-16 rounded-xl border border-black/[0.06] shadow-sm"
        style={{ background: value }}
      />
      <div className="text-center">
        <p className="text-xs font-medium text-neutral-ink">{name}</p>
        <p className={`text-[10px] font-mono ${isLight ? 'text-muted-text' : 'text-muted-text'}`}>
          {value}
        </p>
      </div>
    </div>
  )
}

interface CategoryProps {
  title: string
  swatches: Record<string, string>
}

function Category({ title, swatches }: CategoryProps): React.ReactNode {
  return (
    <div>
      <h3 className="text-sm font-medium text-neutral-ink mb-3 capitalize">{title}</h3>
      <div className="flex flex-wrap gap-4">
        {Object.entries(swatches).map(([name, value]) => (
          <Swatch key={name} name={name} value={value} />
        ))}
      </div>
    </div>
  )
}

export function ColorPaletteSection(): React.ReactNode {
  const categories = {
    paper: colors.paper,
    text: colors.text,
    accent: colors.accent,
    border: colors.border,
    state: colors.state,
    code: colors.code
  }

  return (
    <SectionCard title="Color Palette" description="All color tokens organized by category">
      <div className="flex flex-col gap-6">
        {Object.entries(categories).map(([category, swatches]) => (
          <Category key={category} title={category} swatches={swatches as Record<string, string>} />
        ))}
      </div>
    </SectionCard>
  )
}

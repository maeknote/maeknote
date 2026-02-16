import React from 'react'
import { darkColors, darkGlass } from '../darkColors'
import { typography } from '@renderer/shared/design'
import { effects } from '@renderer/shared/design'
import { PanelIcon } from '@renderer/shared/components'

/* ─── Shared Helpers ─── */

interface DarkSwatchProps {
  name: string
  value: string
}

function DarkSwatch({ name, value }: DarkSwatchProps): React.ReactNode {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
      <div
        style={{
          width: 64,
          height: 64,
          borderRadius: 12,
          border: `1px solid ${darkColors.border.light}`,
          background: value
        }}
      />
      <div style={{ textAlign: 'center' }}>
        <p style={{ fontSize: 12, fontWeight: 500, color: darkColors.text.primary }}>{name}</p>
        <p style={{ fontSize: 10, fontFamily: 'monospace', color: darkColors.text.secondary }}>
          {value}
        </p>
      </div>
    </div>
  )
}

interface DarkCategoryProps {
  title: string
  swatches: Record<string, string>
}

function DarkCategory({ title, swatches }: DarkCategoryProps): React.ReactNode {
  return (
    <div>
      <h3
        style={{
          fontSize: 14,
          fontWeight: 500,
          color: darkColors.text.primary,
          marginBottom: 12,
          textTransform: 'capitalize'
        }}
      >
        {title}
      </h3>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
        {Object.entries(swatches).map(([name, value]) => (
          <DarkSwatch key={name} name={name} value={value} />
        ))}
      </div>
    </div>
  )
}

function DarkSectionCard({
  title,
  description,
  children
}: {
  title: string
  description?: string
  children: React.ReactNode
}): React.ReactNode {
  return (
    <section
      style={{
        borderRadius: 16,
        border: `1px solid ${darkColors.border.default}`,
        background: darkColors.paper.fogGrey,
        padding: 24
      }}
    >
      <div style={{ marginBottom: 20 }}>
        <h2 style={{ fontSize: 18, fontWeight: 600, color: darkColors.text.primary }}>{title}</h2>
        {description && (
          <p style={{ marginTop: 4, fontSize: 14, color: darkColors.text.secondary }}>
            {description}
          </p>
        )}
      </div>
      {children}
    </section>
  )
}

/* ─── 4-1. Dark Color Palette ─── */

function DarkColorPalette(): React.ReactNode {
  const categories = {
    paper: darkColors.paper,
    text: darkColors.text,
    accent: darkColors.accent,
    border: darkColors.border,
    state: darkColors.state
  }

  return (
    <DarkSectionCard title="Dark Color Palette" description="Dark mode color tokens on dark background">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        {Object.entries(categories).map(([category, swatches]) => (
          <DarkCategory key={category} title={category} swatches={swatches} />
        ))}
      </div>
    </DarkSectionCard>
  )
}

/* ─── 4-2. Dark Glass Effect ─── */

function DarkGlassEffect(): React.ReactNode {
  return (
    <DarkSectionCard title="Dark Glass Effect" description="Glassmorphism on dark gradient background">
      <div
        style={{
          borderRadius: 16,
          padding: 48,
          background: `linear-gradient(135deg, ${darkColors.paper.white} 0%, #2A2520 50%, #1A2030 100%)`,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 24
        }}
      >
        {/* Glass Panel Demo */}
        <div
          style={{
            width: 320,
            padding: 24,
            borderRadius: 16,
            background: darkGlass.background,
            border: `1px solid ${darkGlass.border}`,
            backdropFilter: darkGlass.backdropFilter,
            WebkitBackdropFilter: darkGlass.backdropFilter,
            boxShadow: `${darkGlass.shadow}, ${darkGlass.inset}`
          }}
        >
          <h3
            style={{
              fontSize: 14,
              fontWeight: 600,
              color: darkColors.text.primary,
              marginBottom: 8
            }}
          >
            Dark Glass Panel
          </h3>
          <p style={{ fontSize: 13, color: darkColors.text.secondary, lineHeight: 1.5 }}>
            backdrop-filter: blur(32px) saturate(1.5) with semi-transparent dark background and
            subtle white top border.
          </p>
        </div>

        {/* Glass tokens */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'center' }}>
          {Object.entries(darkGlass).map(([key, value]) => (
            <div
              key={key}
              style={{
                padding: '6px 12px',
                borderRadius: 8,
                background: darkColors.border.default,
                fontSize: 11,
                fontFamily: 'monospace',
                color: darkColors.text.secondary
              }}
            >
              <span style={{ color: darkColors.text.tertiary }}>{key}: </span>
              {value}
            </div>
          ))}
        </div>
      </div>
    </DarkSectionCard>
  )
}

/* ─── 4-3. Dark Typography ─── */

function DarkTypography(): React.ReactNode {
  const h3Style: React.CSSProperties = {
    fontSize: 14,
    fontWeight: 500,
    color: darkColors.text.primary,
    marginBottom: 12
  }
  const labelStyle: React.CSSProperties = {
    fontSize: 12,
    fontFamily: 'monospace',
    color: darkColors.text.tertiary,
    flexShrink: 0
  }

  return (
    <DarkSectionCard title="Typography" description="Font families, sizes, weights, and heading styles">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
        {/* Font Families */}
        <div>
          <h3 style={h3Style}>Font Families</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {(['sans', 'mono'] as const).map((family) => (
              <div key={family} style={{ padding: 16, borderRadius: 8, background: darkColors.paper.warmConcrete }}>
                <p style={{ ...labelStyle, marginBottom: 4 }}>{family}</p>
                <p style={{ fontFamily: typography.fontFamily[family].join(', '), fontSize: 16, color: darkColors.text.primary }}>
                  The quick brown fox jumps over the lazy dog — 0123456789
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Font Sizes */}
        <div>
          <h3 style={h3Style}>Font Sizes</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {Object.entries(typography.fontSize).map(([name, size]) => (
              <div key={name} style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
                <span style={{ ...labelStyle, width: 48 }}>{name}</span>
                <span style={{ ...labelStyle, width: 64 }}>{size}</span>
                <span style={{ fontSize: size, color: darkColors.text.primary }}>Design System</span>
              </div>
            ))}
          </div>
        </div>

        {/* Font Weights */}
        <div>
          <h3 style={h3Style}>Font Weights</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {Object.entries(typography.fontWeight).map(([name, weight]) => (
              <div key={name} style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
                <span style={{ ...labelStyle, width: 80 }}>{name}</span>
                <span style={{ ...labelStyle, width: 40 }}>{weight}</span>
                <span style={{ fontWeight: Number(weight), fontSize: 16, color: darkColors.text.primary }}>
                  The quick brown fox jumps over the lazy dog
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Heading Styles */}
        <div>
          <h3 style={h3Style}>Heading Styles</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16, borderRadius: 8, background: darkColors.paper.warmConcrete }}>
            {Object.entries(typography.heading).map(([tag, style]) => (
              <div key={tag} style={{ display: 'flex', alignItems: 'baseline', gap: 16 }}>
                <span style={{ ...labelStyle, width: 32 }}>{tag}</span>
                <span style={{ fontSize: style.fontSize, fontWeight: Number(style.fontWeight), color: darkColors.text.primary }}>
                  Heading {tag.replace('h', '')}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </DarkSectionCard>
  )
}

/* ─── 4-4. Dark Effects ─── */

function DarkEffects(): React.ReactNode {
  const h3Style: React.CSSProperties = {
    fontSize: 14,
    fontWeight: 500,
    color: darkColors.text.primary,
    marginBottom: 12
  }

  return (
    <DarkSectionCard title="Effects" description="Border radius, shadows, and transitions">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
        {/* Border Radius */}
        <div>
          <h3 style={h3Style}>Border Radius</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
            {Object.entries(effects.radius).map(([name, value]) => (
              <div key={name} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                <div
                  style={{
                    width: 64,
                    height: 64,
                    background: `${darkColors.accent.red}26`,
                    border: `2px solid ${darkColors.accent.red}66`,
                    borderRadius: value
                  }}
                />
                <div style={{ textAlign: 'center' }}>
                  <p style={{ fontSize: 12, fontWeight: 500, color: darkColors.text.primary }}>{name}</p>
                  <p style={{ fontSize: 10, fontFamily: 'monospace', color: darkColors.text.secondary }}>{value}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Shadows */}
        <div>
          <h3 style={h3Style}>Shadows</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20 }}>
            {Object.entries(effects.shadow).map(([name, value]) => (
              <div key={name} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                <div
                  style={{
                    width: 80,
                    height: 80,
                    borderRadius: 12,
                    background: darkColors.paper.warmConcrete,
                    boxShadow: value
                  }}
                />
                <p style={{ fontSize: 12, fontWeight: 500, color: darkColors.text.primary }}>{name}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Transitions */}
        <div>
          <h3 style={h3Style}>Transitions</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
            {Object.entries(effects.transition)
              .filter(([name]) => name !== 'none')
              .map(([name, value]) => (
                <div
                  key={name}
                  style={{
                    padding: '12px 20px',
                    borderRadius: 8,
                    border: `1px solid ${darkColors.border.light}`,
                    background: darkColors.paper.warmConcrete,
                    cursor: 'pointer',
                    transition: `all ${value}`
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = darkColors.accent.red
                    e.currentTarget.style.borderColor = darkColors.accent.red
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = darkColors.paper.warmConcrete
                    e.currentTarget.style.borderColor = darkColors.border.light
                  }}
                >
                  <p style={{ fontSize: 12, fontWeight: 500, color: darkColors.text.primary }}>{name}</p>
                  <p style={{ fontSize: 10, fontFamily: 'monospace', color: darkColors.text.secondary }}>{value}</p>
                </div>
              ))}
          </div>
        </div>
      </div>
    </DarkSectionCard>
  )
}

/* ─── 4-5. Dark Components ─── */

function DarkComponents(): React.ReactNode {
  const h3Style: React.CSSProperties = {
    fontSize: 14,
    fontWeight: 500,
    color: darkColors.text.primary,
    marginBottom: 12
  }
  const labelStyle: React.CSSProperties = {
    fontSize: 10,
    color: darkColors.text.tertiary
  }

  // Dark panel toggle button styles
  const expandedBtnStyle: React.CSSProperties = {
    width: 32,
    height: 32,
    borderRadius: '50%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: darkColors.text.secondary,
    background: 'transparent',
    border: 'none',
    cursor: 'pointer',
    transition: 'all 150ms ease'
  }
  const collapsedBtnStyle: React.CSSProperties = {
    width: 32,
    height: 32,
    borderRadius: '50%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: darkColors.text.secondary,
    background: 'rgba(255,255,255,0.04)',
    border: `1px solid ${darkColors.border.subtle}`,
    boxShadow: '0 2px 5px rgba(0,0,0,0.2)',
    cursor: 'pointer',
    transition: 'all 300ms ease'
  }

  return (
    <DarkSectionCard title="Components" description="UI components in dark mode context">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
        {/* PanelIcon */}
        <div>
          <h3 style={h3Style}>PanelIcon</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            {/* Per-panel previews */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
              {/* Explorer */}
              <div>
                <p style={{ fontSize: 12, color: darkColors.text.tertiary, marginBottom: 8 }}>Explorer (left panel)</p>
                <div style={{ display: 'flex', gap: 12 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                    <button
                      style={expandedBtnStyle}
                      onMouseEnter={(e) => { e.currentTarget.style.color = darkColors.text.primary; e.currentTarget.style.background = darkColors.state.hover }}
                      onMouseLeave={(e) => { e.currentTarget.style.color = darkColors.text.secondary; e.currentTarget.style.background = 'transparent' }}
                    >
                      <PanelIcon side="left" isExpanded={true} size={16} />
                    </button>
                    <span style={labelStyle}>expanded</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                    <button
                      style={collapsedBtnStyle}
                      onMouseEnter={(e) => { e.currentTarget.style.color = darkColors.text.primary; e.currentTarget.style.background = 'rgba(255,255,255,0.08)' }}
                      onMouseLeave={(e) => { e.currentTarget.style.color = darkColors.text.secondary; e.currentTarget.style.background = 'rgba(255,255,255,0.04)' }}
                    >
                      <PanelIcon side="left" isExpanded={false} size={16} />
                    </button>
                    <span style={labelStyle}>collapsed</span>
                  </div>
                </div>
              </div>

              {/* Editor (TabBar) */}
              <div>
                <p style={{ fontSize: 12, color: darkColors.text.tertiary, marginBottom: 8 }}>Editor (TabBar)</p>
                <div style={{ display: 'flex', gap: 12 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                    <button
                      style={collapsedBtnStyle}
                      onMouseEnter={(e) => { e.currentTarget.style.color = darkColors.text.primary; e.currentTarget.style.background = 'rgba(255,255,255,0.08)' }}
                      onMouseLeave={(e) => { e.currentTarget.style.color = darkColors.text.secondary; e.currentTarget.style.background = 'rgba(255,255,255,0.04)' }}
                    >
                      <PanelIcon side="left" isExpanded={false} size={16} />
                    </button>
                    <span style={labelStyle}>left toggle</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                    <button
                      style={collapsedBtnStyle}
                      onMouseEnter={(e) => { e.currentTarget.style.color = darkColors.text.primary; e.currentTarget.style.background = 'rgba(255,255,255,0.08)' }}
                      onMouseLeave={(e) => { e.currentTarget.style.color = darkColors.text.secondary; e.currentTarget.style.background = 'rgba(255,255,255,0.04)' }}
                    >
                      <PanelIcon side="right" isExpanded={false} size={16} />
                    </button>
                    <span style={labelStyle}>right toggle</span>
                  </div>
                </div>
              </div>

              {/* Chat */}
              <div>
                <p style={{ fontSize: 12, color: darkColors.text.tertiary, marginBottom: 8 }}>Chat (right panel)</p>
                <div style={{ display: 'flex', gap: 12 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                    <button
                      style={expandedBtnStyle}
                      onMouseEnter={(e) => { e.currentTarget.style.color = darkColors.text.primary; e.currentTarget.style.background = darkColors.state.hover }}
                      onMouseLeave={(e) => { e.currentTarget.style.color = darkColors.text.secondary; e.currentTarget.style.background = 'transparent' }}
                    >
                      <PanelIcon side="right" isExpanded={true} size={16} />
                    </button>
                    <span style={labelStyle}>expanded</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                    <button
                      style={collapsedBtnStyle}
                      onMouseEnter={(e) => { e.currentTarget.style.color = darkColors.text.primary; e.currentTarget.style.background = 'rgba(255,255,255,0.08)' }}
                      onMouseLeave={(e) => { e.currentTarget.style.color = darkColors.text.secondary; e.currentTarget.style.background = 'rgba(255,255,255,0.04)' }}
                    >
                      <PanelIcon side="right" isExpanded={false} size={16} />
                    </button>
                    <span style={labelStyle}>collapsed</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Combined layout preview */}
            <div>
              <p style={{ fontSize: 12, color: darkColors.text.tertiary, marginBottom: 8 }}>Combined layout</p>
              {/* Both expanded */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  height: 38,
                  borderRadius: 8,
                  border: `1px solid ${darkColors.border.default}`,
                  background: darkColors.paper.fogGrey,
                  overflow: 'hidden'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', padding: '0 12px', height: '100%', borderRight: `1px solid ${darkColors.border.default}`, background: darkColors.paper.warmConcrete }}>
                  <span style={{ ...expandedBtnStyle, width: 28, height: 28, color: darkColors.text.secondary }}>
                    <PanelIcon side="left" isExpanded={true} size={16} />
                  </span>
                </div>
                <div style={{ flex: 1, padding: '0 12px', fontSize: 11, color: darkColors.text.tertiary }}>Editor area</div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start', padding: '0 12px', height: '100%', borderLeft: `1px solid ${darkColors.border.default}`, background: darkColors.paper.warmConcrete }}>
                  <span style={{ ...expandedBtnStyle, width: 28, height: 28, color: darkColors.text.secondary }}>
                    <PanelIcon side="right" isExpanded={true} size={16} />
                  </span>
                </div>
              </div>
              {/* Both collapsed */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  height: 38,
                  borderRadius: 8,
                  border: `1px solid ${darkColors.border.default}`,
                  background: darkColors.paper.fogGrey,
                  overflow: 'hidden',
                  marginTop: 8
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', padding: '0 12px', height: '100%', borderRight: `1px solid ${darkColors.border.default}` }}>
                  <span style={{ ...collapsedBtnStyle, width: 28, height: 28 }}>
                    <PanelIcon side="left" isExpanded={false} size={16} />
                  </span>
                </div>
                <div style={{ flex: 1, padding: '0 12px', fontSize: 11, color: darkColors.text.tertiary }}>Both panels collapsed</div>
                <div style={{ display: 'flex', alignItems: 'center', padding: '0 12px', height: '100%', borderLeft: `1px solid ${darkColors.border.default}` }}>
                  <span style={{ ...collapsedBtnStyle, width: 28, height: 28 }}>
                    <PanelIcon side="right" isExpanded={false} size={16} />
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Button mockups */}
        <div>
          <h3 style={h3Style}>Button</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div>
              <p style={{ fontSize: 12, color: darkColors.text.tertiary, marginBottom: 8 }}>Variants</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {[
                  { label: 'Default', bg: darkColors.accent.red, color: '#fff', border: 'none' },
                  { label: 'Destructive', bg: darkColors.accent.destructive, color: '#fff', border: 'none' },
                  { label: 'Outline', bg: 'transparent', color: darkColors.text.primary, border: `1px solid ${darkColors.border.light}` },
                  { label: 'Secondary', bg: darkColors.state.hover, color: darkColors.text.primary, border: 'none' },
                  { label: 'Ghost', bg: 'transparent', color: darkColors.text.primary, border: 'none' }
                ].map((btn) => (
                  <div
                    key={btn.label}
                    style={{
                      padding: '6px 16px',
                      borderRadius: 6,
                      fontSize: 13,
                      fontWeight: 500,
                      background: btn.bg,
                      color: btn.color,
                      border: btn.border,
                      cursor: 'default'
                    }}
                  >
                    {btn.label}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* MenuItem mockups */}
        <div>
          <h3 style={h3Style}>MenuItem & MenuSeparator</h3>
          <div
            style={{
              width: 256,
              borderRadius: 12,
              background: darkGlass.background,
              border: `1px solid ${darkGlass.border}`,
              backdropFilter: darkGlass.backdropFilter,
              WebkitBackdropFilter: darkGlass.backdropFilter,
              boxShadow: `${darkGlass.shadow}, ${darkGlass.inset}`,
              padding: 6
            }}
          >
            {[
              { icon: '📋', label: 'Copy', shortcut: '⌘C' },
              { icon: '📄', label: 'Selected Item', selected: true },
              { separator: true },
              { icon: '🗑', label: 'Delete', destructive: true },
              { icon: '📁', label: 'Disabled Item', disabled: true }
            ].map((item, i) =>
              'separator' in item ? (
                <div key={i} style={{ height: 1, background: darkColors.border.default, margin: '4px 8px' }} />
              ) : (
                <div
                  key={i}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '6px 8px',
                    borderRadius: 6,
                    fontSize: 13,
                    color: item.disabled
                      ? darkColors.text.tertiary
                      : item.destructive
                        ? darkColors.accent.destructive
                        : darkColors.text.primary,
                    background: item.selected ? darkColors.state.selected : 'transparent',
                    opacity: item.disabled ? 0.5 : 1,
                    cursor: 'default'
                  }}
                >
                  <span style={{ fontSize: 14, width: 16, textAlign: 'center' }}>{item.icon}</span>
                  <span style={{ flex: 1 }}>{item.label}</span>
                  {'shortcut' in item && (
                    <span style={{ fontSize: 11, color: darkColors.text.tertiary }}>{item.shortcut}</span>
                  )}
                </div>
              )
            )}
          </div>
        </div>

        {/* Header mockup */}
        <div>
          <h3 style={h3Style}>Header</h3>
          <div
            style={{
              borderRadius: 12,
              border: `1px solid ${darkColors.border.default}`,
              overflow: 'hidden'
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 16px',
                background: darkColors.paper.warmConcrete,
                borderBottom: `1px solid ${darkColors.border.default}`
              }}
            >
              <span style={{ fontSize: 14, fontWeight: 500, color: darkColors.text.primary }}>Sample Header</span>
              <span style={{ fontSize: 12, color: darkColors.text.tertiary }}>Right content</span>
            </div>
          </div>
        </div>
      </div>
    </DarkSectionCard>
  )
}

/* ─── 4-6. Three-Panel Combined Mockup ─── */

/* --- Explorer Mock --- */

function ExplorerMock(): React.ReactNode {
  const files: { name: string; type: string; depth: number; selected?: boolean }[] = [
    { name: 'src/', type: 'folder', depth: 0 },
    { name: 'main/', type: 'folder', depth: 1 },
    { name: 'renderer/', type: 'folder', depth: 1 },
    { name: 'App.tsx', type: 'file', depth: 2, selected: true },
    { name: 'index.ts', type: 'file', depth: 2 },
    { name: 'shared/', type: 'folder', depth: 1 },
    { name: 'components/', type: 'folder', depth: 2 },
    { name: 'Button.tsx', type: 'file', depth: 3 },
    { name: 'features/', type: 'folder', depth: 1 },
    { name: 'editor/', type: 'folder', depth: 2 }
  ]

  return (
    <div
      style={{
        width: 220,
        flexShrink: 0,
        background: darkColors.paper.fogGrey,
        borderRight: `1px solid ${darkColors.border.default}`,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden'
      }}
    >
      {/* Explorer header */}
      <div
        style={{
          padding: '10px 12px',
          borderBottom: `1px solid ${darkColors.border.default}`,
          fontSize: 11,
          fontWeight: 600,
          color: darkColors.text.secondary,
          textTransform: 'uppercase',
          letterSpacing: 0.5
        }}
      >
        Explorer
      </div>

      {/* File tree */}
      <div style={{ flex: 1, padding: '4px 0', overflow: 'auto' }}>
        {files.map((file, i) => (
          <div
            key={i}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '4px 12px',
              paddingLeft: 12 + file.depth * 16,
              fontSize: 13,
              color: file.selected ? darkColors.text.primary : darkColors.text.secondary,
              background: file.selected ? darkColors.state.selected : 'transparent',
              borderRadius: file.selected ? 4 : 0,
              margin: file.selected ? '0 4px' : 0,
              cursor: 'default'
            }}
          >
            <span style={{ fontSize: 14, width: 16, textAlign: 'center' }}>
              {file.type === 'folder' ? '📁' : '📄'}
            </span>
            <span>{file.name}</span>
          </div>
        ))}
      </div>

      {/* Footer */}
      <div
        style={{
          padding: '8px 12px',
          borderTop: `1px solid ${darkColors.border.default}`,
          display: 'flex',
          gap: 8
        }}
      >
        <span
          style={{
            fontSize: 14,
            cursor: 'default',
            opacity: 0.6
          }}
        >
          ⚙
        </span>
        <span
          style={{
            fontSize: 14,
            cursor: 'default',
            opacity: 0.6
          }}
        >
          🎨
        </span>
      </div>
    </div>
  )
}

/* --- Editor Mock --- */

function EditorMock(): React.ReactNode {
  return (
    <div
      style={{
        flex: 1,
        background: darkColors.paper.white,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        position: 'relative'
      }}
    >
      {/* Tab bar */}
      <div
        style={{
          display: 'flex',
          borderBottom: `1px solid ${darkColors.border.default}`,
          background: darkColors.paper.fogGrey
        }}
      >
        {/* Active tab */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '8px 16px',
            fontSize: 13,
            color: darkColors.text.primary,
            background: darkColors.paper.white,
            borderBottom: `2px solid ${darkColors.accent.red}`
          }}
        >
          <span style={{ fontSize: 12 }}>📄</span>
          Meeting Notes.md
          <span
            style={{
              fontSize: 11,
              color: darkColors.text.tertiary,
              marginLeft: 4,
              cursor: 'default'
            }}
          >
            ×
          </span>
        </div>
        {/* Inactive tab */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '8px 16px',
            fontSize: 13,
            color: darkColors.text.tertiary,
            borderBottom: '2px solid transparent'
          }}
        >
          <span style={{ fontSize: 12 }}>📄</span>
          README.md
          <span
            style={{
              fontSize: 11,
              color: darkColors.text.tertiary,
              marginLeft: 4,
              cursor: 'default'
            }}
          >
            ×
          </span>
        </div>
      </div>

      {/* Editor content area */}
      <div style={{ flex: 1, padding: '24px 32px', overflow: 'auto' }}>
        {/* Title */}
        <h1
          style={{
            fontSize: 28,
            fontWeight: 700,
            color: darkColors.text.primary,
            marginBottom: 16,
            lineHeight: 1.3
          }}
        >
          Meeting Notes
        </h1>

        {/* Paragraph */}
        <p
          style={{
            fontSize: 15,
            color: darkColors.text.primary,
            lineHeight: 1.7,
            marginBottom: 12
          }}
        >
          Today we discussed the upcoming dark mode implementation. The key decision was to use{' '}
          <code
            style={{
              background: 'rgba(255,255,255,0.06)',
              padding: '2px 6px',
              borderRadius: 4,
              fontSize: 13,
              fontFamily: 'monospace',
              color: darkColors.accent.red
            }}
          >
            OKLCH
          </code>{' '}
          color space for perceptually uniform color transformations.
        </p>

        {/* Code block */}
        <div
          style={{
            background: '#161514',
            borderRadius: 8,
            padding: 16,
            marginBottom: 16,
            border: `1px solid ${darkColors.border.default}`
          }}
        >
          <div
            style={{
              fontSize: 11,
              color: darkColors.text.tertiary,
              marginBottom: 8,
              fontFamily: 'monospace'
            }}
          >
            typescript
          </div>
          <pre
            style={{
              fontSize: 13,
              fontFamily: 'monospace',
              lineHeight: 1.6,
              color: darkColors.text.primary,
              margin: 0
            }}
          >
            <span style={{ color: '#C586C0' }}>const</span>{' '}
            <span style={{ color: '#9CDCFE' }}>darkPaper</span>{' '}
            <span style={{ color: darkColors.text.tertiary }}>=</span>{' '}
            <span style={{ color: '#CE9178' }}>&apos;#1C1B1A&apos;</span>
            {'\n'}
            <span style={{ color: '#C586C0' }}>const</span>{' '}
            <span style={{ color: '#9CDCFE' }}>lightness</span>{' '}
            <span style={{ color: darkColors.text.tertiary }}>=</span>{' '}
            <span style={{ color: '#B5CEA8' }}>1.0</span>{' '}
            <span style={{ color: darkColors.text.tertiary }}>-</span>{' '}
            <span style={{ color: '#9CDCFE' }}>L_light</span>
          </pre>
        </div>

        {/* Blockquote */}
        <div
          style={{
            borderLeft: `3px solid ${darkColors.accent.red}`,
            paddingLeft: 16,
            marginBottom: 20,
            color: darkColors.text.secondary,
            fontSize: 14,
            fontStyle: 'italic',
            lineHeight: 1.6
          }}
        >
          Avoid pure black (#000000) to prevent halation for astigmatic users.
        </div>

        {/* Slash command trigger text */}
        <p
          style={{
            fontSize: 15,
            color: darkColors.text.tertiary,
            marginBottom: 4
          }}
        >
          Type a command...
        </p>

        {/* Slash Command Dropdown — Dark Glass */}
        <div
          style={{
            width: 280,
            borderRadius: 12,
            background: darkGlass.background,
            border: `1px solid ${darkGlass.border}`,
            backdropFilter: darkGlass.backdropFilter,
            WebkitBackdropFilter: darkGlass.backdropFilter,
            boxShadow: `${darkGlass.shadow}, ${darkGlass.inset}`,
            padding: '6px 0',
            overflow: 'hidden'
          }}
        >
          {[
            {
              icon: '📝',
              title: 'Heading',
              desc: 'Large section heading',
              selected: true
            },
            { icon: '✓', title: 'Task List', desc: 'Track tasks with checkboxes' },
            { icon: '💻', title: 'Code Block', desc: 'Syntax highlighted code' },
            { icon: '📊', title: 'Table', desc: 'Insert a data table' },
            { icon: '—', title: 'Divider', desc: 'Horizontal separator' }
          ].map((item, i) => (
            <div
              key={i}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '8px 12px',
                background: item.selected ? darkColors.state.selected : 'transparent',
                cursor: 'default'
              }}
            >
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  background: item.selected
                    ? 'rgba(96,165,250,0.12)'
                    : 'rgba(255,255,255,0.04)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 15,
                  flexShrink: 0
                }}
              >
                {item.icon}
              </div>
              <div>
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 500,
                    color: item.selected ? '#93B8F7' : darkColors.text.primary
                  }}
                >
                  {item.title}
                </div>
                <div style={{ fontSize: 11, color: darkColors.text.tertiary }}>{item.desc}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/* --- Chat Panel Mock --- */

function ChatMock(): React.ReactNode {
  return (
    <div
      style={{
        width: 280,
        flexShrink: 0,
        background: darkColors.paper.warmStone,
        borderLeft: `1px solid ${darkColors.border.default}`,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden'
      }}
    >
      {/* Chat header */}
      <div
        style={{
          padding: '10px 14px',
          borderBottom: `1px solid ${darkColors.border.default}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 14, fontWeight: 600, color: darkColors.text.primary }}>
            Chat
          </span>
          <span style={{ fontSize: 11, color: darkColors.text.tertiary }}>▾</span>
        </div>
        <span
          style={{
            fontSize: 18,
            color: darkColors.text.tertiary,
            cursor: 'default'
          }}
        >
          +
        </span>
      </div>

      {/* Model selector */}
      <div
        style={{
          padding: '6px 14px',
          borderBottom: `1px solid ${darkColors.border.default}`,
          fontSize: 11,
          color: darkColors.text.tertiary,
          display: 'flex',
          alignItems: 'center',
          gap: 4
        }}
      >
        <span
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: '#4ADE80',
            display: 'inline-block'
          }}
        />
        Claude 3.5 Sonnet
      </div>

      {/* Messages */}
      <div style={{ flex: 1, padding: 14, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
        {/* User bubble */}
        <div style={{ alignSelf: 'flex-end', maxWidth: '85%' }}>
          <div
            style={{
              background: darkColors.border.default,
              borderRadius: '12px 12px 4px 12px',
              padding: '8px 12px',
              fontSize: 13,
              color: darkColors.text.primary,
              lineHeight: 1.5
            }}
          >
            How should I structure the dark mode color tokens?
          </div>
        </div>

        {/* AI bubble */}
        <div style={{ alignSelf: 'flex-start', maxWidth: '85%' }}>
          <div
            style={{
              background: 'rgba(255,255,255,0.04)',
              borderRadius: '12px 12px 12px 4px',
              padding: '10px 12px',
              fontSize: 13,
              color: darkColors.text.primary,
              lineHeight: 1.6
            }}
          >
            <p style={{ marginBottom: 8 }}>
              Use a mirrored token structure with OKLCH transformations:
            </p>
            {/* Inline code block in chat */}
            <div
              style={{
                background: '#161514',
                borderRadius: 6,
                padding: '8px 10px',
                fontFamily: 'monospace',
                fontSize: 12,
                color: darkColors.text.primary,
                lineHeight: 1.5,
                border: `1px solid ${darkColors.border.default}`
              }}
            >
              L_dark = 1.0 - L_light
              {'\n'}
              C_dark = C * 0.8
              {'\n'}
              H_dark = H_light
            </div>
          </div>
        </div>

        {/* Second user bubble */}
        <div style={{ alignSelf: 'flex-end', maxWidth: '85%' }}>
          <div
            style={{
              background: darkColors.border.default,
              borderRadius: '12px 12px 4px 12px',
              padding: '8px 12px',
              fontSize: 13,
              color: darkColors.text.primary,
              lineHeight: 1.5
            }}
          >
            What about the glass effect?
          </div>
        </div>
      </div>

      {/* Input area */}
      <div
        style={{
          padding: '10px 14px',
          borderTop: `1px solid ${darkColors.border.default}`
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            background: 'rgba(255,255,255,0.04)',
            borderRadius: 10,
            border: `1px solid ${darkColors.border.light}`,
            padding: '8px 12px'
          }}
        >
          <span
            style={{
              flex: 1,
              fontSize: 13,
              color: darkColors.text.tertiary
            }}
          >
            Message...
          </span>
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: 8,
              background: darkColors.accent.red,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            <span style={{ color: '#fff', fontSize: 14 }}>↑</span>
          </div>
        </div>
      </div>
    </div>
  )
}

/* --- Three-Panel Mockup --- */

function ThreePanelMockup(): React.ReactNode {
  return (
    <DarkSectionCard
      title="3-Panel Dark Mode Mockup"
      description="Explorer + Editor (with slash command dropdown) + Chat Panel"
    >
      <div
        style={{
          borderRadius: 12,
          overflow: 'hidden',
          border: `1px solid ${darkColors.border.light}`,
          display: 'flex',
          height: 600
        }}
      >
        <ExplorerMock />
        <EditorMock />
        <ChatMock />
      </div>
    </DarkSectionCard>
  )
}

/* ─── Main Section ─── */

export function DarkModeSection(): React.ReactNode {
  return (
    <div
      style={{
        background: darkColors.paper.white,
        minHeight: '100%',
        padding: '32px 0'
      }}
    >
      <div style={{ maxWidth: 1100, margin: '0 auto', padding: '0 32px', display: 'flex', flexDirection: 'column', gap: 32 }}>
        <DarkColorPalette />
        <DarkTypography />
        <DarkEffects />
        <DarkGlassEffect />
        <DarkComponents />
        <ThreePanelMockup />
      </div>
    </div>
  )
}

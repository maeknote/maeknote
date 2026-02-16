import React from 'react'
import { colors } from '@renderer/shared/design'
import { SectionCard } from '../components/SectionCard'

/* --- Explorer Mock (Light) --- */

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
        background: colors.paper.fogGrey,
        borderRight: `1px solid ${colors.border.default}`,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden'
      }}
    >
      {/* Explorer header */}
      <div
        style={{
          padding: '10px 12px',
          borderBottom: `1px solid ${colors.border.default}`,
          fontSize: 11,
          fontWeight: 600,
          color: colors.text.secondary,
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
              color: file.selected ? colors.text.primary : colors.text.secondary,
              background: file.selected ? colors.state.selected : 'transparent',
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
          borderTop: `1px solid ${colors.border.default}`,
          display: 'flex',
          gap: 8
        }}
      >
        <span style={{ fontSize: 14, cursor: 'default', opacity: 0.5 }}>⚙</span>
        <span style={{ fontSize: 14, cursor: 'default', opacity: 0.5 }}>🎨</span>
      </div>
    </div>
  )
}

/* --- Editor Mock (Light) --- */

function EditorMock(): React.ReactNode {
  return (
    <div
      style={{
        flex: 1,
        background: colors.paper.white,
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
          borderBottom: `1px solid ${colors.border.default}`,
          background: colors.paper.fogGrey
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
            color: colors.text.primary,
            background: colors.paper.white,
            borderBottom: `2px solid ${colors.accent.red}`
          }}
        >
          <span style={{ fontSize: 12 }}>📄</span>
          Meeting Notes.md
          <span style={{ fontSize: 11, color: colors.text.tertiary, marginLeft: 4, cursor: 'default' }}>×</span>
        </div>
        {/* Inactive tab */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '8px 16px',
            fontSize: 13,
            color: colors.text.tertiary,
            borderBottom: '2px solid transparent'
          }}
        >
          <span style={{ fontSize: 12 }}>📄</span>
          README.md
          <span style={{ fontSize: 11, color: colors.text.tertiary, marginLeft: 4, cursor: 'default' }}>×</span>
        </div>
      </div>

      {/* Editor content area */}
      <div style={{ flex: 1, padding: '24px 32px', overflow: 'auto' }}>
        {/* Title */}
        <h1
          style={{
            fontSize: 28,
            fontWeight: 700,
            color: colors.text.primary,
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
            color: colors.text.primary,
            lineHeight: 1.7,
            marginBottom: 12
          }}
        >
          Today we discussed the upcoming design system refinement. The key decision was to use{' '}
          <code
            style={{
              background: 'rgba(0,0,0,0.04)',
              padding: '2px 6px',
              borderRadius: 4,
              fontSize: 13,
              fontFamily: 'monospace',
              color: colors.accent.red
            }}
          >
            OKLCH
          </code>{' '}
          color space for perceptually uniform color transformations.
        </p>

        {/* Code block */}
        <div
          style={{
            background: colors.code.background,
            borderRadius: 8,
            padding: 16,
            marginBottom: 16,
            border: `1px solid ${colors.border.default}`
          }}
        >
          <div
            style={{
              fontSize: 11,
              color: '#888',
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
              color: colors.code.text,
              margin: 0
            }}
          >
            <span style={{ color: '#C586C0' }}>const</span>{' '}
            <span style={{ color: '#9CDCFE' }}>paperWhite</span>{' '}
            <span style={{ color: '#888' }}>=</span>{' '}
            <span style={{ color: '#CE9178' }}>&apos;#FFFFFF&apos;</span>
            {'\n'}
            <span style={{ color: '#C586C0' }}>const</span>{' '}
            <span style={{ color: '#9CDCFE' }}>accentRed</span>{' '}
            <span style={{ color: '#888' }}>=</span>{' '}
            <span style={{ color: '#CE9178' }}>&apos;#C04E3E&apos;</span>
          </pre>
        </div>

        {/* Blockquote */}
        <div
          style={{
            borderLeft: `3px solid ${colors.accent.red}`,
            paddingLeft: 16,
            marginBottom: 20,
            color: colors.text.secondary,
            fontSize: 14,
            fontStyle: 'italic',
            lineHeight: 1.6
          }}
        >
          Use warm neutral backgrounds to reduce visual fatigue and maintain a paper-like feel.
        </div>

        {/* Slash command trigger text */}
        <p style={{ fontSize: 15, color: colors.text.tertiary, marginBottom: 4 }}>
          Type a command...
        </p>

        {/* Slash Command Dropdown — Light Glass */}
        <div
          className="glass-surface"
          style={{
            width: 280,
            borderRadius: 12,
            padding: '6px 0',
            overflow: 'hidden'
          }}
        >
          {[
            { icon: '📝', title: 'Heading', desc: 'Large section heading', selected: true },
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
                background: item.selected ? colors.state.selected : 'transparent',
                cursor: 'default'
              }}
            >
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  background: item.selected ? 'rgba(59,130,246,0.1)' : 'rgba(0,0,0,0.03)',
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
                    color: item.selected ? '#2563EB' : colors.text.primary
                  }}
                >
                  {item.title}
                </div>
                <div style={{ fontSize: 11, color: colors.text.tertiary }}>{item.desc}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/* --- Chat Panel Mock (Light) --- */

function ChatMock(): React.ReactNode {
  return (
    <div
      style={{
        width: 280,
        flexShrink: 0,
        background: colors.paper.warmConcrete,
        borderLeft: `1px solid ${colors.border.default}`,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden'
      }}
    >
      {/* Chat header */}
      <div
        style={{
          padding: '10px 14px',
          borderBottom: `1px solid ${colors.border.default}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 14, fontWeight: 600, color: colors.text.primary }}>Chat</span>
          <span style={{ fontSize: 11, color: colors.text.tertiary }}>▾</span>
        </div>
        <span style={{ fontSize: 18, color: colors.text.tertiary, cursor: 'default' }}>+</span>
      </div>

      {/* Model selector */}
      <div
        style={{
          padding: '6px 14px',
          borderBottom: `1px solid ${colors.border.default}`,
          fontSize: 11,
          color: colors.text.tertiary,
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
              background: colors.border.default,
              borderRadius: '12px 12px 4px 12px',
              padding: '8px 12px',
              fontSize: 13,
              color: colors.text.primary,
              lineHeight: 1.5
            }}
          >
            How should I structure the color tokens?
          </div>
        </div>

        {/* AI bubble */}
        <div style={{ alignSelf: 'flex-start', maxWidth: '85%' }}>
          <div
            style={{
              background: 'rgba(0,0,0,0.03)',
              borderRadius: '12px 12px 12px 4px',
              padding: '10px 12px',
              fontSize: 13,
              color: colors.text.primary,
              lineHeight: 1.6
            }}
          >
            <p style={{ marginBottom: 8 }}>
              Use a semantic token structure with OKLCH transformations:
            </p>
            <div
              style={{
                background: colors.code.background,
                borderRadius: 6,
                padding: '8px 10px',
                fontFamily: 'monospace',
                fontSize: 12,
                color: colors.code.text,
                lineHeight: 1.5,
                border: `1px solid ${colors.border.default}`
              }}
            >
              paper.white = #FFFFFF
              {'\n'}
              paper.fogGrey = #F9F9F8
              {'\n'}
              accent.red = #C04E3E
            </div>
          </div>
        </div>

        {/* Second user bubble */}
        <div style={{ alignSelf: 'flex-end', maxWidth: '85%' }}>
          <div
            style={{
              background: colors.border.default,
              borderRadius: '12px 12px 4px 12px',
              padding: '8px 12px',
              fontSize: 13,
              color: colors.text.primary,
              lineHeight: 1.5
            }}
          >
            What about the glass effect?
          </div>
        </div>
      </div>

      {/* Input area */}
      <div style={{ padding: '10px 14px', borderTop: `1px solid ${colors.border.default}` }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            background: 'rgba(0,0,0,0.02)',
            borderRadius: 10,
            border: `1px solid ${colors.border.light}`,
            padding: '8px 12px'
          }}
        >
          <span style={{ flex: 1, fontSize: 13, color: colors.text.tertiary }}>Message...</span>
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: 8,
              background: colors.accent.red,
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

/* --- Main Export --- */

export function MockupSection(): React.ReactNode {
  return (
    <SectionCard
      title="3-Panel Light Mode Mockup"
      description="Explorer + Editor (with slash command dropdown) + Chat Panel"
    >
      <div
        style={{
          borderRadius: 12,
          overflow: 'hidden',
          border: `1px solid ${colors.border.default}`,
          display: 'flex',
          height: 600
        }}
      >
        <ExplorerMock />
        <EditorMock />
        <ChatMock />
      </div>
    </SectionCard>
  )
}

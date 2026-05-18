import { type ReactElement } from 'react'
import {
  Bot,
  ChevronRight,
  Columns3,
  Database,
  Palette,
  PanelLeftClose,
  PanelRightClose,
  SlidersHorizontal,
  Type,
  Wand2
} from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useSettingsStore, useAppSettings, useMaekWorkspaces } from '../stores/settingsStore'
import {
  applyFontFamily,
  applyFontSize,
  applyKeyColor,
  applyLineSpacing,
  applyTheme
} from '../hooks/useInitializeSettings'
import {
  AI_PROVIDERS,
  ALL_MODELS,
  FONT_PRESETS,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  FONT_SIZE_STEP,
  KEY_COLOR_PRESETS,
  LINE_SPACING_MAX,
  LINE_SPACING_MIN,
  LINE_SPACING_STEP
} from '../types'
import type { AppSettings, FontFamily, KeyColor, ThemeMode } from '../types'

const THEME_OPTIONS: { id: ThemeMode; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' }
]

function TypeCard({
  icon: Icon,
  title,
  path,
  control
}: {
  icon: typeof Palette
  title: string
  path: string
  control: string
}): ReactElement {
  return (
    <div className="rounded-lg border border-[var(--glass-border)] bg-surface-overlay/40 p-3">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface-overlay text-muted-text">
          <Icon className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-neutral-ink">{title}</p>
          <p className="mt-1 truncate font-mono text-[11px] text-muted-text">{path}</p>
          <p className="mt-2 text-xs text-muted-text">{control}</p>
        </div>
      </div>
    </div>
  )
}

function ToggleButton({
  selected,
  label,
  onClick
}: {
  selected: boolean
  label: string
  onClick: () => void
}): ReactElement {
  return (
    <button
      onClick={onClick}
      className={cn(
        'rounded-md px-2.5 py-1 text-xs transition-colors',
        selected
          ? 'bg-surface-overlay text-neutral-ink font-medium'
          : 'text-muted-text hover:text-neutral-ink'
      )}
    >
      {label}
    </button>
  )
}

function SectionTitle({ children }: { children: string }): ReactElement {
  return <h3 className="mb-4 text-xs text-muted-text uppercase tracking-wider">{children}</h3>
}

export function MaekNoteSettingsPage(): ReactElement {
  const appSettings = useAppSettings()
  const workspaces = useMaekWorkspaces()
  const setAppSettings = useSettingsStore((s) => s.setAppSettings)
  const setActivePage = useSettingsStore((s) => s.setActivePage)

  const selectedModel = ALL_MODELS.find((model) => model.id === appSettings.defaultModel)
  const selectedProvider = selectedModel
    ? AI_PROVIDERS.find((provider) => provider.id === selectedModel.providerId)
    : null

  const persistSettings = async (partial: Partial<AppSettings>): Promise<void> => {
    setAppSettings({ ...appSettings, ...partial })
    await window.api.setAppSettings(partial)
  }

  const handleThemeChange = async (theme: ThemeMode): Promise<void> => {
    applyTheme(theme)
    await persistSettings({ theme })
  }

  const handleKeyColorChange = async (keyColor: KeyColor): Promise<void> => {
    applyKeyColor(keyColor)
    await persistSettings({ keyColor })
  }

  const handleFontFamilyChange = async (fontFamily: FontFamily): Promise<void> => {
    const editor = { ...appSettings.editor, fontFamily }
    applyFontFamily(fontFamily)
    await persistSettings({ editor })
  }

  const handleFontSizeChange = async (fontSize: number): Promise<void> => {
    const editor = { ...appSettings.editor, fontSize }
    applyFontSize(fontSize)
    await persistSettings({ editor })
  }

  const handleLineSpacingChange = async (lineSpacing: number): Promise<void> => {
    const editor = { ...appSettings.editor, lineSpacing }
    applyLineSpacing(lineSpacing)
    await persistSettings({ editor })
  }

  const handleLayoutChange = async (side: 'left' | 'right', collapsed: boolean): Promise<void> => {
    const layout = {
      ...appSettings.layout,
      ...(side === 'left' ? { isLeftCollapsed: collapsed } : { isRightCollapsed: collapsed })
    }
    await persistSettings({ layout })
  }

  return (
    <div className="space-y-8">
      <section>
        <SectionTitle>Setting types</SectionTitle>
        <div className="grid grid-cols-2 gap-3">
          <TypeCard
            icon={Palette}
            title="Appearance"
            path="theme, keyColor"
            control="Theme selector and color swatches"
          />
          <TypeCard
            icon={Type}
            title="Editor"
            path="editor.*"
            control="Font selector, size slider, spacing slider"
          />
          <TypeCard
            icon={Bot}
            title="Intelligence"
            path="defaultModel, enabledModels"
            control="Model selector and provider cards"
          />
          <TypeCard
            icon={Columns3}
            title="Layout"
            path="layout.*"
            control="Sidebar restore toggles"
          />
          <TypeCard
            icon={Database}
            title="Workspaces"
            path="maekWorkspaces"
            control="Folder list and add/remove actions"
          />
          <TypeCard
            icon={SlidersHorizontal}
            title="API keys"
            path="apiKeys"
            control="Provider-scoped secure key fields"
          />
        </div>
      </section>

      <section>
        <SectionTitle>Appearance</SectionTitle>
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-neutral-ink">Theme</span>
            <div className="inline-flex items-center rounded-lg border border-[var(--color-input-border)] bg-[var(--color-input-bg)] p-0.5">
              {THEME_OPTIONS.map((option) => (
                <ToggleButton
                  key={option.id}
                  selected={appSettings.theme === option.id}
                  label={option.label}
                  onClick={() => void handleThemeChange(option.id)}
                />
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-neutral-ink">Key color</span>
            <div className="flex items-center gap-1.5">
              {KEY_COLOR_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  onClick={() => void handleKeyColorChange(preset.id)}
                  className={cn(
                    'flex h-7 w-7 items-center justify-center rounded-full border transition-colors',
                    appSettings.keyColor === preset.id
                      ? 'border-neutral-ink'
                      : 'border-[var(--color-input-border)] hover:border-[var(--color-input-border-focus)]'
                  )}
                  aria-label={`Use ${preset.label}`}
                  title={preset.label}
                >
                  <span
                    className="h-4 w-4 rounded-full"
                    style={{ backgroundColor: preset.value }}
                  />
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section>
        <SectionTitle>Editor</SectionTitle>
        <div className="space-y-4">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm text-neutral-ink">Font</span>
              <span className="text-xs text-muted-text">
                {FONT_PRESETS.find((font) => font.id === appSettings.editor.fontFamily)?.label ??
                  'Custom'}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {FONT_PRESETS.map((font) => (
                <button
                  key={font.id}
                  onClick={() => void handleFontFamilyChange(font.id)}
                  className={cn(
                    'rounded-lg border px-3 py-2 text-left text-sm transition-colors',
                    appSettings.editor.fontFamily === font.id
                      ? 'border-neutral-ink bg-surface-overlay text-neutral-ink'
                      : 'border-[var(--glass-border)] text-muted-text hover:text-neutral-ink'
                  )}
                >
                  {font.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm text-neutral-ink">Font size</span>
              <span className="text-xs text-muted-text">
                {appSettings.editor.fontSize.toFixed(1)}px
              </span>
            </div>
            <input
              type="range"
              min={FONT_SIZE_MIN}
              max={FONT_SIZE_MAX}
              step={FONT_SIZE_STEP}
              value={appSettings.editor.fontSize}
              onChange={(event) => void handleFontSizeChange(parseFloat(event.target.value))}
              className="w-full accent-[var(--color-maek-red)]"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm text-neutral-ink">Line spacing</span>
              <span className="text-xs text-muted-text">
                {appSettings.editor.lineSpacing.toFixed(1)}
              </span>
            </div>
            <input
              type="range"
              min={LINE_SPACING_MIN}
              max={LINE_SPACING_MAX}
              step={LINE_SPACING_STEP}
              value={appSettings.editor.lineSpacing}
              onChange={(event) => void handleLineSpacingChange(parseFloat(event.target.value))}
              className="w-full accent-[var(--color-maek-red)]"
            />
          </div>
        </div>
      </section>

      <section>
        <SectionTitle>Intelligence</SectionTitle>
        <div className="rounded-lg border border-[var(--glass-border)] bg-surface-overlay/40 p-3">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-neutral-ink">
                {selectedModel?.label ?? 'No default model'}
              </p>
              <p className="mt-1 text-xs text-muted-text">
                {selectedProvider?.label ?? 'Select a provider model'} ·{' '}
                {appSettings.enabledModels.length} enabled
              </p>
            </div>
            <button
              onClick={() => setActivePage('intelligence')}
              className="flex items-center gap-1 rounded-lg border border-[var(--glass-border)] px-2.5 py-1.5 text-xs text-muted-text transition-colors hover:text-neutral-ink"
            >
              Manage
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      <section>
        <SectionTitle>Layout</SectionTitle>
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-lg border border-[var(--glass-border)] px-3 py-2.5">
            <div className="flex items-center gap-3">
              <PanelLeftClose className="h-4 w-4 text-muted-text" />
              <div>
                <p className="text-sm text-neutral-ink">Restore left sidebar collapsed</p>
                <p className="text-xs text-muted-text">
                  Used when the workspace layout is restored.
                </p>
              </div>
            </div>
            <button
              onClick={() => void handleLayoutChange('left', !appSettings.layout.isLeftCollapsed)}
              className={cn(
                'flex h-6 w-10 items-center rounded-full border p-0.5 transition-colors',
                appSettings.layout.isLeftCollapsed
                  ? 'justify-end border-[var(--color-maek-red)] bg-[var(--color-maek-red)]'
                  : 'justify-start border-[var(--color-input-border)] bg-[var(--color-input-bg)]'
              )}
              aria-label="Toggle left sidebar restore state"
            >
              <span className="h-4 w-4 rounded-full bg-white shadow-sm" />
            </button>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-[var(--glass-border)] px-3 py-2.5">
            <div className="flex items-center gap-3">
              <PanelRightClose className="h-4 w-4 text-muted-text" />
              <div>
                <p className="text-sm text-neutral-ink">Restore right panel collapsed</p>
                <p className="text-xs text-muted-text">
                  Used when the workspace layout is restored.
                </p>
              </div>
            </div>
            <button
              onClick={() => void handleLayoutChange('right', !appSettings.layout.isRightCollapsed)}
              className={cn(
                'flex h-6 w-10 items-center rounded-full border p-0.5 transition-colors',
                appSettings.layout.isRightCollapsed
                  ? 'justify-end border-[var(--color-maek-red)] bg-[var(--color-maek-red)]'
                  : 'justify-start border-[var(--color-input-border)] bg-[var(--color-input-bg)]'
              )}
              aria-label="Toggle right panel restore state"
            >
              <span className="h-4 w-4 rounded-full bg-white shadow-sm" />
            </button>
          </div>
        </div>
      </section>

      <section>
        <SectionTitle>Workspace data</SectionTitle>
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => setActivePage('data')}
            className="rounded-lg border border-[var(--glass-border)] bg-surface-overlay/40 p-3 text-left transition-colors hover:bg-surface-overlay"
          >
            <Database className="mb-3 h-4 w-4 text-muted-text" />
            <p className="text-sm font-medium text-neutral-ink">
              {workspaces.length} workspace folders
            </p>
            <p className="mt-1 text-xs text-muted-text">
              Manage registered local-first workspaces.
            </p>
          </button>
          <div className="rounded-lg border border-[var(--glass-border)] bg-surface-overlay/40 p-3">
            <Wand2 className="mb-3 h-4 w-4 text-muted-text" />
            <p className="text-sm font-medium text-neutral-ink">Provider secrets</p>
            <p className="mt-1 text-xs text-muted-text">
              API keys stay provider-scoped and are edited under Intelligence.
            </p>
          </div>
        </div>
      </section>
    </div>
  )
}

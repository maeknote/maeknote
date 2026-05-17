import { useEffect, useMemo, useState, type ReactElement } from 'react'
import { useWorkspaceStore } from '../../explorer/stores/workspaceStore'
import {
  getWorkspaceSettingsDefinitionForPath,
  WORKSPACE_SETTINGS_DIR_NAME,
  WORKSPACE_SETTINGS_DISPLAY_NAME
} from '../../explorer/utils/workspaceSettings'

type SettingReadState =
  | { status: 'folder' }
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | {
      status: 'ready'
      kind: 'text' | 'markdown'
      content: string
      json: unknown
      size: number
      mime: string | null
    }
  | {
      status: 'unsupported'
      size: number
      mime: string | null
      isBinary: boolean
    }

interface SettingItem {
  id: string
  name: string
  depth: number
  isDir: boolean
}

const KNOWN_SETTINGS: Record<string, string> = {
  'config.json': 'Workspace metadata',
  'tabs.json': 'Open tab session',
  'recentFiles.json': 'Recent file ranking',
  'folder-appearance.json': 'Folder appearance settings',
  'database.sqlite': 'Database registry and view state',
  'settings.json': 'Agent settings',
  'CLAUDE.md': 'Claude project instructions',
  'AGENTS.md': 'Agent project instructions',
  'mcp.json': 'MCP server configuration'
}

function parseJson(content: string): unknown {
  try {
    return JSON.parse(content)
  } catch {
    return null
  }
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

function describeSetting(relativePath: string): string {
  const fileName = relativePath.split('/').pop() ?? relativePath
  return KNOWN_SETTINGS[fileName] ?? 'Workspace setting'
}

function valueSummary(value: unknown): string {
  if (Array.isArray(value)) return `${value.length} items`
  if (value && typeof value === 'object') return `${Object.keys(value).length} keys`
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (value === null) return 'null'
  return typeof value
}

function jsonRows(json: unknown): Array<{ key: string; value: string }> {
  if (!json || typeof json !== 'object') return []

  if (Array.isArray(json)) {
    return json.slice(0, 12).map((value, index) => ({
      key: String(index),
      value: valueSummary(value)
    }))
  }

  return Object.entries(json)
    .slice(0, 16)
    .map(([key, value]) => ({
      key,
      value: valueSummary(value)
    }))
}

function previewText(content: string): string {
  const trimmed = content.trim()
  if (!trimmed) return 'Empty file'
  const lines = trimmed.split(/\r?\n/).slice(0, 18)
  return lines.join('\n')
}

interface WorkspaceSettingsViewProps {
  settingsPath: string
  settingsName: string
}

export function WorkspaceSettingsView({
  settingsPath,
  settingsName
}: WorkspaceSettingsViewProps): ReactElement {
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const rawFiles = useWorkspaceStore((s) => s.rawFiles)
  const settingsDefinition = rootPath
    ? getWorkspaceSettingsDefinitionForPath(settingsPath, rootPath)
    : null
  const settingsDirName =
    settingsDefinition?.dirName ??
    (settingsName.match(/^\.[^/]+$/) ? settingsName : WORKSPACE_SETTINGS_DIR_NAME)
  const settingsDisplayName =
    settingsDefinition?.displayName ?? settingsName ?? WORKSPACE_SETTINGS_DISPLAY_NAME
  const [readStates, setReadStates] = useState<Record<string, SettingReadState>>({})

  const settingsItems = useMemo<SettingItem[]>(() => {
    if (!settingsPath) return []

    return rawFiles
      .filter((file) => file.id.startsWith(`${settingsPath}/`))
      .map((file) => {
        const name = file.id.slice(settingsPath.length + 1)
        return {
          id: file.id,
          name,
          depth: name.split('/').length - 1,
          isDir: file.isDir
        }
      })
      .sort((a, b) => {
        if (a.depth !== b.depth) return a.depth - b.depth
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
        return a.name.toLowerCase().localeCompare(b.name.toLowerCase())
      })
  }, [rawFiles, settingsPath])

  useEffect(() => {
    let cancelled = false
    const files = settingsItems.filter((item) => !item.isDir)

    if (files.length === 0) {
      return
    }

    void Promise.all(
      files.map(async (item) => {
        const result = await window.api.readFile(item.id)
        if (cancelled) return

        setReadStates((current) => {
          if (!result.success) {
            return { ...current, [item.id]: { status: 'error', error: result.error } }
          }

          if (result.kind === 'unsupported') {
            return {
              ...current,
              [item.id]: {
                status: 'unsupported',
                size: result.size,
                mime: result.mime,
                isBinary: result.isBinary
              }
            }
          }

          return {
            ...current,
            [item.id]: {
              status: 'ready',
              kind: result.kind,
              content: result.content,
              json: parseJson(result.content),
              size: result.size,
              mime: result.mime
            }
          }
        })
      })
    )

    return () => {
      cancelled = true
    }
  }, [settingsItems])

  const summary = useMemo(() => {
    const fileCount = settingsItems.filter((item) => !item.isDir).length
    const folderCount = settingsItems.length - fileCount
    const loadedSize = settingsItems.reduce((total, item) => {
      const state = readStates[item.id]
      if (!state) return total
      if (state.status === 'ready' || state.status === 'unsupported') return total + state.size
      return total
    }, 0)
    return { fileCount, folderCount, loadedSize }
  }, [readStates, settingsItems])

  return (
    <article className="h-full overflow-auto px-8 py-6">
      <div className="mx-auto flex max-w-5xl flex-col gap-6">
        <header className="flex flex-col gap-3 border-b border-border-subtle pb-5">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <div className="text-xs font-medium uppercase text-muted-text">{settingsDirName}</div>
              <h1 className="mt-1 text-2xl font-semibold text-neutral-ink">
                {settingsDisplayName}
              </h1>
            </div>
            <div className="text-right font-mono text-xs text-muted-text">{settingsPath}</div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Metric label="Files" value={String(summary.fileCount)} />
            <Metric label="Folders" value={String(summary.folderCount)} />
            <Metric label="Known Size" value={formatBytes(summary.loadedSize)} />
          </div>
        </header>

        <section className="grid gap-3">
          {settingsItems.length > 0 ? (
            settingsItems.map((item) => (
              <SettingPanel
                key={item.id}
                item={item}
                state={
                  readStates[item.id] ?? (item.isDir ? { status: 'folder' } : { status: 'loading' })
                }
              />
            ))
          ) : (
            <div className="border-y border-border-subtle py-4 text-sm text-muted-text">
              No settings files found.
            </div>
          )}
        </section>
      </div>
    </article>
  )
}

function Metric({ label, value }: { label: string; value: string }): ReactElement {
  return (
    <div className="border border-border-subtle px-3 py-2">
      <div className="text-[11px] uppercase text-muted-text">{label}</div>
      <div className="mt-1 font-mono text-sm text-neutral-ink">{value}</div>
    </div>
  )
}

function SettingPanel({
  item,
  state
}: {
  item: SettingItem
  state: SettingReadState
}): ReactElement {
  const rows = state.status === 'ready' ? jsonRows(state.json) : []
  const isJson = rows.length > 0

  return (
    <div className="border border-border-subtle bg-surface">
      <div className="flex items-start justify-between gap-4 border-b border-border-subtle px-4 py-3">
        <div className="min-w-0">
          <div className="truncate font-mono text-sm text-neutral-ink">{item.name}</div>
          <div className="mt-1 text-xs text-muted-text">
            {item.isDir ? 'Managed folder' : describeSetting(item.name)}
          </div>
        </div>
        <div className="shrink-0 font-mono text-xs text-muted-text">{statusLabel(state)}</div>
      </div>

      <div className="px-4 py-3">
        {state.status === 'folder' ? (
          <div className="text-sm text-muted-text">Folder</div>
        ) : state.status === 'loading' ? (
          <div className="text-sm text-muted-text">Loading</div>
        ) : state.status === 'error' ? (
          <div className="text-sm text-maek-red">{state.error}</div>
        ) : state.status === 'unsupported' ? (
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <Detail label="Type" value={state.isBinary ? 'Binary file' : 'Unsupported file'} />
            <Detail label="MIME" value={state.mime ?? 'Unknown'} />
            <Detail label="Size" value={formatBytes(state.size)} />
          </dl>
        ) : (
          <div className="grid gap-4">
            <dl className="grid grid-cols-3 gap-3 text-sm">
              <Detail label="Type" value={state.kind === 'markdown' ? 'Markdown' : 'Text'} />
              <Detail label="MIME" value={state.mime ?? 'Plain text'} />
              <Detail label="Size" value={formatBytes(state.size)} />
            </dl>

            {isJson ? (
              <div className="grid gap-2">
                <div className="text-xs font-medium uppercase text-muted-text">Data</div>
                <div className="grid gap-1">
                  {rows.map((row) => (
                    <div
                      key={row.key}
                      className="grid grid-cols-[minmax(120px,220px)_1fr] gap-3 border-t border-border-subtle py-2 text-sm"
                    >
                      <div className="truncate font-mono text-muted-text">{row.key}</div>
                      <div className="min-w-0 truncate text-neutral-ink">{row.value}</div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="grid gap-2">
              <div className="text-xs font-medium uppercase text-muted-text">Preview</div>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap border border-border-subtle bg-surface-muted p-3 font-mono text-xs leading-5 text-neutral-ink">
                {previewText(state.content)}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function Detail({ label, value }: { label: string; value: string }): ReactElement {
  return (
    <div>
      <dt className="text-[11px] uppercase text-muted-text">{label}</dt>
      <dd className="mt-1 truncate font-mono text-xs text-neutral-ink">{value}</dd>
    </div>
  )
}

function statusLabel(state: SettingReadState): string {
  switch (state.status) {
    case 'folder':
      return 'folder'
    case 'loading':
      return 'loading'
    case 'error':
      return 'error'
    case 'unsupported':
      return formatBytes(state.size)
    case 'ready':
      return formatBytes(state.size)
  }
}

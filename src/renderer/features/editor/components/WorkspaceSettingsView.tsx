import { useEffect, useMemo, useState, type ReactElement } from 'react'
import { ExternalLink, FileCode2, Folder, Settings2, Sparkles } from 'lucide-react'
import { basename, normalizePath } from '@renderer/lib/pathUtils'
import { useWorkspaceStore } from '../../explorer/stores/workspaceStore'
import {
  getWorkspaceSettingsDefinitionForPath,
  type WorkspaceSettingsKind,
  WORKSPACE_SETTINGS_DIR_NAME,
  WORKSPACE_SETTINGS_DISPLAY_NAME
} from '../../explorer/utils/workspaceSettings'
import { useTabStore } from '../stores/tabStore'
import { resolveTabOpenPayload } from '../utils/openFileTab'
import type { AgentSkill, AgentSkillProvider } from '@shared/types'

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

interface SettingsProfile {
  title: string
  description: string
  groups: Array<{
    title: string
    description: string
    paths: string[]
  }>
}

interface RuntimeSettingsSummary {
  model: string | null
  reasoningEffort: string | null
  source: string | null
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

function stripInlineTomlComment(value: string): string {
  let quote: '"' | "'" | null = null

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index]
    if ((character === '"' || character === "'") && value[index - 1] !== '\\') {
      quote = quote === character ? null : (quote ?? character)
    }
    if (character === '#' && !quote) {
      return value.slice(0, index).trim()
    }
  }

  return value.trim()
}

function cleanConfigValue(value: unknown): string | null {
  if (typeof value === 'string') return value.trim() || null
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return null
}

function readTomlValue(content: string, keys: string[]): string | null {
  const keyPattern = keys.map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  const linePattern = new RegExp(`^\\s*(${keyPattern})\\s*=\\s*(.+?)\\s*$`, 'm')
  const match = content.match(linePattern)
  if (!match) return null

  const rawValue = stripInlineTomlComment(match[2])
  if (!rawValue) return null

  const quotedMatch = rawValue.match(/^["']([\s\S]*)["']$/)
  return quotedMatch ? quotedMatch[1].trim() : rawValue
}

function findJsonValue(value: unknown, keys: string[]): string | null {
  if (!value || typeof value !== 'object') return null

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findJsonValue(item, keys)
      if (found) return found
    }
    return null
  }

  for (const [key, nestedValue] of Object.entries(value)) {
    if (keys.includes(key)) {
      const cleaned = cleanConfigValue(nestedValue)
      if (cleaned) return cleaned
    }
  }

  for (const nestedValue of Object.values(value)) {
    const found = findJsonValue(nestedValue, keys)
    if (found) return found
  }

  return null
}

function getReadySetting(
  relativePath: string,
  items: SettingItem[],
  readStates: Record<string, SettingReadState>
): Extract<SettingReadState, { status: 'ready' }> | null {
  const item = items.find((candidate) => candidate.name === relativePath)
  if (!item) return null

  const state = readStates[item.id]
  return state?.status === 'ready' ? state : null
}

function getRuntimeSettingsSummary(
  kind: WorkspaceSettingsKind,
  items: SettingItem[],
  readStates: Record<string, SettingReadState>
): RuntimeSettingsSummary | null {
  if (kind === 'maek') return null

  if (kind === 'codex') {
    const config = getReadySetting('config.toml', items, readStates)
    return {
      model: config
        ? readTomlValue(config.content, ['model', 'active_model', 'default_model'])
        : null,
      reasoningEffort: config
        ? readTomlValue(config.content, [
            'model_reasoning_effort',
            'reasoning_effort',
            'reasoningEffort'
          ])
        : null,
      source: config ? 'config.toml' : null
    }
  }

  const settings =
    getReadySetting('settings.local.json', items, readStates) ??
    getReadySetting('settings.json', items, readStates)

  return {
    model: settings
      ? findJsonValue(settings.json, ['model', 'activeModel', 'active_model', 'defaultModel'])
      : null,
    reasoningEffort: settings
      ? findJsonValue(settings.json, [
          'reasoningEffort',
          'reasoning_effort',
          'modelReasoningEffort',
          'model_reasoning_effort',
          'thinkingBudget',
          'thinking_budget'
        ])
      : null,
    source: settings
      ? getReadySetting('settings.local.json', items, readStates)
        ? 'settings.local.json'
        : 'settings.json'
      : null
  }
}

const SETTINGS_PROFILES: Record<WorkspaceSettingsKind, SettingsProfile> = {
  maek: {
    title: 'Maek Note workspace state',
    description:
      'Local-first workspace metadata, tab sessions, database state, and display metadata.',
    groups: [
      {
        title: 'Workspace identity',
        description: 'Workspace metadata and Maek-managed folder state.',
        paths: ['config.json', 'folder-appearance.json']
      },
      {
        title: 'Session restore',
        description: 'Open tabs, split panes, tab groups, and recent-file ranking.',
        paths: ['tabs.json', 'recentFiles.json']
      },
      {
        title: 'Database index',
        description: 'Notion-style database registry, rows, schema, and view state.',
        paths: ['database.sqlite']
      }
    ]
  },
  codex: {
    title: 'Codex project configuration',
    description: 'Project-scoped Codex files such as config, instructions, skills, and MCP setup.',
    groups: [
      {
        title: 'Config',
        description:
          'TOML settings for models, approvals, sandboxing, MCP servers, and skill overrides.',
        paths: ['config.toml']
      },
      {
        title: 'Instructions',
        description: 'Repository guidance loaded by Codex when working in this workspace.',
        paths: ['AGENTS.md']
      },
      {
        title: 'Skills',
        description: 'Reusable Agent Skills discovered from .agents/skills.',
        paths: ['.agents/skills', 'skills.config']
      }
    ]
  },
  claude: {
    title: 'Claude Code project configuration',
    description:
      'Project-scoped Claude Code settings, memory, skills, agents, and MCP configuration.',
    groups: [
      {
        title: 'Settings',
        description: 'JSON settings for permissions, hooks, env vars, plugins, and model defaults.',
        paths: ['settings.json', 'settings.local.json']
      },
      {
        title: 'Memory and MCP',
        description: 'Project instructions and team-shared MCP server configuration.',
        paths: ['CLAUDE.md', '.mcp.json']
      },
      {
        title: 'Skills and agents',
        description: 'Reusable skills and specialized subagents under .claude.',
        paths: ['skills/<name>/SKILL.md', 'agents/*.md']
      }
    ]
  }
}

function providerForKind(kind: WorkspaceSettingsKind | undefined): AgentSkillProvider | null {
  if (kind === 'codex') return 'codex'
  if (kind === 'claude') return 'claude'
  return null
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
  const [skillScan, setSkillScan] = useState<{
    provider: AgentSkillProvider | null
    status: 'idle' | 'ready' | 'error'
    skills: AgentSkill[]
    error: string | null
  }>({
    provider: null,
    status: 'idle',
    skills: [],
    error: null
  })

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

  const skillProvider = providerForKind(settingsDefinition?.kind)

  useEffect(() => {
    if (!skillProvider) return

    let cancelled = false

    void window.api.getAgentSkills().then((result) => {
      if (cancelled) return
      if (result.success) {
        setSkillScan({
          provider: skillProvider,
          status: 'ready',
          skills: result.skills,
          error: null
        })
      } else {
        setSkillScan({
          provider: skillProvider,
          status: 'error',
          skills: [],
          error: result.error
        })
      }
    })

    return () => {
      cancelled = true
    }
  }, [skillProvider])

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

        {settingsDefinition ? (
          <SpecializedSettingsOverview
            kind={settingsDefinition.kind}
            settingsPath={settingsPath}
            items={settingsItems}
            readStates={readStates}
            skills={
              skillProvider && skillScan.provider === skillProvider
                ? skillScan.skills.filter((skill) => skill.provider === skillProvider)
                : []
            }
            isLoadingSkills={Boolean(
              skillProvider && (skillScan.provider !== skillProvider || skillScan.status === 'idle')
            )}
            skillsError={
              skillProvider && skillScan.provider === skillProvider ? skillScan.error : null
            }
          />
        ) : null}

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

function SpecializedSettingsOverview({
  kind,
  settingsPath,
  items,
  readStates,
  skills,
  isLoadingSkills,
  skillsError
}: {
  kind: WorkspaceSettingsKind
  settingsPath: string
  items: SettingItem[]
  readStates: Record<string, SettingReadState>
  skills: AgentSkill[]
  isLoadingSkills: boolean
  skillsError: string | null
}): ReactElement {
  const profile = SETTINGS_PROFILES[kind]
  const itemNames = new Set(items.map((item) => item.name))
  const runtimeSummary = getRuntimeSettingsSummary(kind, items, readStates)

  return (
    <section className="grid gap-4">
      <div className="border border-border-subtle bg-surface px-4 py-3">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 items-center justify-center border border-border-subtle text-muted-text">
            <Settings2 className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-neutral-ink">{profile.title}</h2>
            <p className="mt-1 text-sm leading-6 text-muted-text">{profile.description}</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {profile.groups.map((group) => {
          const hasKnownPath = group.paths.some((path) => itemNames.has(path))
          return (
            <div key={group.title} className="border border-border-subtle bg-surface px-4 py-3">
              <div className="flex items-center gap-2">
                <FileCode2 className="h-4 w-4 text-muted-text" />
                <h3 className="text-sm font-medium text-neutral-ink">{group.title}</h3>
              </div>
              <p className="mt-2 min-h-[40px] text-xs leading-5 text-muted-text">
                {group.description}
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {group.paths.map((path) => (
                  <span
                    key={path}
                    className={[
                      'border px-2 py-0.5 font-mono text-[11px]',
                      itemNames.has(path) || hasKnownPath
                        ? 'border-border-subtle text-neutral-ink'
                        : 'border-border-subtle text-muted-text'
                    ].join(' ')}
                  >
                    {path}
                  </span>
                ))}
              </div>
            </div>
          )
        })}
      </div>

      {runtimeSummary ? <RuntimeSettingsPanel summary={runtimeSummary} /> : null}

      {kind === 'codex' || kind === 'claude' ? (
        <AgentSkillOverview
          provider={kind}
          settingsPath={settingsPath}
          skills={skills}
          isLoading={isLoadingSkills}
          error={skillsError}
        />
      ) : null}
    </section>
  )
}

function RuntimeSettingsPanel({ summary }: { summary: RuntimeSettingsSummary }): ReactElement {
  return (
    <div className="border border-border-subtle bg-surface px-4 py-3">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-sm font-medium text-neutral-ink">Runtime</h3>
        <span className="font-mono text-[11px] text-muted-text">{summary.source ?? 'No file'}</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Detail label="Active Model" value={summary.model ?? 'Not configured'} />
        <Detail label="Reasoning Effort" value={summary.reasoningEffort ?? 'Not configured'} />
      </div>
    </div>
  )
}

function AgentSkillOverview({
  provider,
  settingsPath,
  skills,
  isLoading,
  error
}: {
  provider: AgentSkillProvider
  settingsPath: string
  skills: AgentSkill[]
  isLoading: boolean
  error: string | null
}): ReactElement {
  const normalizedSettingsPath = normalizePath(settingsPath)
  const workspaceSkills = skills.filter((skill) => {
    const skillDirectoryPath = normalizePath(skill.directoryPath)
    if (skillDirectoryPath.startsWith(`${normalizedSettingsPath}/`)) return true
    return skillDirectoryPath === normalizedSettingsPath
  })
  const [expandedReferences, setExpandedReferences] = useState<Set<string>>(() => new Set())

  const handleOpenSkill = (skill: AgentSkill): void => {
    void resolveTabOpenPayload(skill.skillPath).then((payload) => {
      if (!payload) return
      useTabStore
        .getState()
        .openTab(skill.skillPath, basename(skill.skillPath), skill.name, payload, false)
    })
  }

  const toggleReferences = (skillPath: string): void => {
    setExpandedReferences((current) => {
      const next = new Set(current)
      if (next.has(skillPath)) {
        next.delete(skillPath)
      } else {
        next.add(skillPath)
      }
      return next
    })
  }

  return (
    <div className="border border-border-subtle bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-4 py-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-muted-text" />
          <h3 className="text-sm font-medium text-neutral-ink">Skills</h3>
        </div>
        <div className="font-mono text-xs text-muted-text">{workspaceSkills.length} found</div>
      </div>

      <div className="grid gap-3 px-4 py-3">
        {error ? <div className="text-sm text-maek-red">{error}</div> : null}
        {isLoading ? <div className="text-sm text-muted-text">Loading skills</div> : null}
        {!isLoading && !error && workspaceSkills.length === 0 ? (
          <div className="text-sm text-muted-text">
            No {provider === 'codex' ? 'Codex' : 'Claude Code'} skills found for this workspace.
          </div>
        ) : null}

        {workspaceSkills.map((skill) => (
          <div key={skill.skillPath} className="border border-border-subtle px-3 py-3">
            {(() => {
              const isReferenceExpanded = expandedReferences.has(skill.skillPath)
              return (
                <>
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-sm font-medium text-neutral-ink">{skill.name}</h4>
                        <span className="border border-border-subtle px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-muted-text">
                          {skill.scope}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-5 text-muted-text">
                        {skill.description || 'No description in SKILL.md'}
                      </p>
                      <p className="mt-2 truncate font-mono text-[11px] text-muted-text">
                        {skill.skillPath}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        onClick={() => toggleReferences(skill.skillPath)}
                        className="border border-border-subtle px-2.5 py-1.5 text-xs text-muted-text transition-colors hover:text-neutral-ink"
                        aria-expanded={isReferenceExpanded}
                      >
                        {isReferenceExpanded ? 'Hide references' : 'Show references'}
                      </button>
                      <button
                        onClick={() => handleOpenSkill(skill)}
                        className="flex items-center gap-1 border border-border-subtle px-2.5 py-1.5 text-xs text-muted-text transition-colors hover:text-neutral-ink"
                      >
                        Open SKILL.md
                        <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {isReferenceExpanded ? (
                    <div className="mt-3 border-t border-border-subtle pt-3">
                      <div className="mb-2 flex items-center gap-2 text-[11px] uppercase tracking-wider text-muted-text">
                        <Folder className="h-3.5 w-3.5" />
                        Reference files
                      </div>
                      {skill.supportFiles.length === 0 ? (
                        <div className="text-xs text-muted-text">No supporting files</div>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {skill.supportFiles.map((file) => (
                            <span
                              key={file.path}
                              className="border border-border-subtle px-2 py-0.5 font-mono text-[11px] text-muted-text"
                              title={file.path}
                            >
                              {file.relativePath}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : null}
                </>
              )
            })()}
          </div>
        ))}
      </div>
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

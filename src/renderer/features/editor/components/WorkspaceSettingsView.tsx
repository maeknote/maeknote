import { useEffect, useMemo, useState, type ReactElement } from 'react'
import { basename, join, normalizePath } from '@renderer/lib/pathUtils'
import { cn } from '@renderer/lib/utils'
import { useToast } from '@renderer/shared/components'
import { useWorkspaceStore } from '../../explorer/stores/workspaceStore'
import {
  getWorkspaceSettingsDefinitionForPath,
  type WorkspaceSettingsKind,
  WORKSPACE_SETTINGS_DIR_NAME,
  WORKSPACE_SETTINGS_DISPLAY_NAME
} from '../../explorer/utils/workspaceSettings'
import { useTabStore } from '../stores/tabStore'
import { resolveTabOpenPayload } from '../utils/openFileTab'
import type {
  AgentSkill,
  AgentSkillProvider,
  FolderAppearanceData,
  MaekWorkspaceConfig,
  RecentFilesData,
  TabSession
} from '@shared/types'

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

interface RuntimeSettingsSummary {
  model: string | null
  reasoningEffort: string | null
  source: string | null
}

type ConfigProviderKind = Extract<WorkspaceSettingsKind, 'codex' | 'claude'>

interface PromptSample {
  id: string
  name: string
  template: string
}

interface SkillToolRule {
  id: string
  name: string
  allowedTools: string
  deniedTools: string
}

interface LocalConfigDraft {
  model: string
  provider: string
  effort: string
  samples: PromptSample[]
  skills: SkillToolRule[]
  claudeAskTools: string
  env: Array<{ id: string; key: string; value: string }>
}

interface LoadedLocalConfig {
  draft: LocalConfigDraft
  rawContent: string | null
  exists: boolean
  error: string | null
}

interface MaekDashboardState {
  config: MaekWorkspaceConfig
  rawConfig: string | null
  configExists: boolean
  configError: string | null
  tabs: TabSession | null
  tabsError: string | null
  recents: RecentFilesData
  recentsError: string | null
  folderAppearance: FolderAppearanceData
  folderAppearanceError: string | null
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

function createDraftId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

const MODEL_OPTIONS = ['gpt-5.4', 'gpt-5.4-mini', 'gpt-5.3-codex', 'claude-sonnet-4.5']
const EFFORT_OPTIONS = ['low', 'medium', 'high', 'max']

function defaultLocalConfigDraft(kind: ConfigProviderKind): LocalConfigDraft {
  return {
    model: '',
    provider: kind === 'codex' ? 'openai' : 'anthropic',
    effort: 'medium',
    samples: [],
    skills: [],
    claudeAskTools: '',
    env: []
  }
}

function defaultMaekConfig(rootPath: string): MaekWorkspaceConfig {
  return {
    version: 1,
    name: basename(rootPath),
    createdAt: Date.now()
  }
}

function defaultRecentFiles(): RecentFilesData {
  return { version: 1, entries: {} }
}

function defaultFolderAppearance(): FolderAppearanceData {
  return { version: 1, folders: {} }
}

function emptyTabSession(): TabSession {
  return {
    version: 4,
    activeTabId: null,
    tabs: [],
    tabGroups: [],
    editorSplit: {
      layout: 'single',
      activePaneId: 'main',
      panes: [{ id: 'main', activeTabId: null, tabIds: [] }]
    }
  }
}

function mergeMaekConfig(rawContent: string | null, config: MaekWorkspaceConfig): string {
  let existing: Record<string, unknown> = {}
  if (rawContent) {
    try {
      const parsed = JSON.parse(rawContent)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        existing = parsed as Record<string, unknown>
      }
    } catch {
      existing = {}
    }
  }

  return `${JSON.stringify(
    {
      ...existing,
      version: config.version,
      name: config.name,
      createdAt: config.createdAt,
      ...(config.description?.trim() ? { description: config.description.trim() } : {})
    },
    null,
    2
  )}\n`
}

function splitCsv(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

function parseStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function parsePromptSamples(value: unknown): PromptSample[] {
  if (!Array.isArray(value)) return []

  return value.map((item, index) => {
    if (typeof item === 'string') {
      return { id: createDraftId(`sample-${index}`), name: `Sample ${index + 1}`, template: item }
    }
    if (item && typeof item === 'object') {
      const record = item as Record<string, unknown>
      return {
        id: createDraftId(`sample-${index}`),
        name: typeof record.name === 'string' ? record.name : `Sample ${index + 1}`,
        template:
          typeof record.template === 'string'
            ? record.template
            : typeof record.prompt === 'string'
              ? record.prompt
              : ''
      }
    }
    return { id: createDraftId(`sample-${index}`), name: `Sample ${index + 1}`, template: '' }
  })
}

function parseEnv(value: unknown): LocalConfigDraft['env'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return []
  return Object.entries(value).map(([key, envValue], index) => ({
    id: createDraftId(`env-${index}`),
    key,
    value: typeof envValue === 'string' ? envValue : String(envValue ?? '')
  }))
}

function parseClaudeConfig(content: string): LoadedLocalConfig {
  const parsed = JSON.parse(content) as Record<string, unknown>
  const permissions =
    parsed.permissions &&
    typeof parsed.permissions === 'object' &&
    !Array.isArray(parsed.permissions)
      ? (parsed.permissions as Record<string, unknown>)
      : {}
  const allow = parseStringArray(permissions.allow)
  const deny = parseStringArray(permissions.deny)
  const ask = parseStringArray(permissions.ask)

  return {
    exists: true,
    rawContent: content,
    error: null,
    draft: {
      ...defaultLocalConfigDraft('claude'),
      model: typeof parsed.model === 'string' ? parsed.model : '',
      effort: typeof parsed.effort === 'string' ? parsed.effort : 'medium',
      samples: parsePromptSamples(parsed.customPromptSamples),
      skills:
        allow.length > 0 || deny.length > 0
          ? [
              {
                id: createDraftId('skill'),
                name: 'Workspace tools',
                allowedTools: allow.join(', '),
                deniedTools: deny.join(', ')
              }
            ]
          : [],
      claudeAskTools: ask.join(', '),
      env: parseEnv(parsed.env)
    }
  }
}

function stripTomlQuotes(value: string): string {
  const trimmed = value.trim()
  const quoted = trimmed.match(/^["']([\s\S]*)["']$/)
  return quoted ? quoted[1] : trimmed
}

function readTomlString(content: string, key: string, section: string | null = null): string {
  const lines = content.split(/\r?\n/)
  let currentSection: string | null = null

  for (const line of lines) {
    const sectionMatch = line.match(/^\s*\[([^\]]+)\]\s*$/)
    if (sectionMatch) {
      currentSection = sectionMatch[1]
      continue
    }
    if (currentSection !== section) continue
    const match = line.match(new RegExp(`^\\s*${key}\\s*=\\s*(.+?)\\s*(?:#.*)?$`))
    if (match) return stripTomlQuotes(match[1])
  }

  return ''
}

function readTomlArray(content: string, key: string, section: string): string[] {
  const sectionMatch = content.match(new RegExp(`\\[${section}\\]([\\s\\S]*?)(?:\\n\\[|$)`))
  if (!sectionMatch) return []
  const match = sectionMatch[1].match(new RegExp(`${key}\\s*=\\s*\\[([\\s\\S]*?)\\]`))
  if (!match) return []
  return Array.from(match[1].matchAll(/"((?:\\"|[^"])*)"/g)).map((item) =>
    item[1].replace(/\\"/g, '"')
  )
}

function readTomlTemplates(content: string): PromptSample[] {
  const sectionMatch = content.match(/\[samples\]([\s\S]*?)(?:\n\[|$)/)
  const templatesLine = sectionMatch?.[1].match(/templates\s*=\s*\[([\s\S]*?)\]/)
  if (!templatesLine) return []

  const objectTemplates = Array.from(
    templatesLine[1].matchAll(
      /\{\s*name\s*=\s*"((?:\\"|[^"])*)"\s*,\s*template\s*=\s*"((?:\\"|[^"])*)"\s*\}/g
    )
  ).map((match, index) => ({
    id: createDraftId(`sample-${index}`),
    name: match[1].replace(/\\"/g, '"'),
    template: match[2].replace(/\\"/g, '"')
  }))

  if (objectTemplates.length > 0) return objectTemplates

  return readTomlArray(content, 'templates', 'samples').map((template, index) => ({
    id: createDraftId(`sample-${index}`),
    name: `Sample ${index + 1}`,
    template
  }))
}

function parseCodexConfig(content: string): LoadedLocalConfig {
  const allowedTools = readTomlArray(content, 'allowed_tools', 'skills')
  const deniedTools = readTomlArray(content, 'denied_tools', 'skills')

  return {
    exists: true,
    rawContent: content,
    error: null,
    draft: {
      ...defaultLocalConfigDraft('codex'),
      model: readTomlString(content, 'model'),
      provider: readTomlString(content, 'provider'),
      effort: readTomlString(content, 'reasoning_effort') || 'medium',
      samples: readTomlTemplates(content),
      skills:
        allowedTools.length > 0 || deniedTools.length > 0
          ? [
              {
                id: createDraftId('skill'),
                name: 'Workspace tools',
                allowedTools: allowedTools.join(', '),
                deniedTools: deniedTools.join(', ')
              }
            ]
          : [],
      claudeAskTools: '',
      env: []
    }
  }
}

function tomlQuote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`
}

function tomlArray(values: string[]): string {
  return `[${values.map(tomlQuote).join(', ')}]`
}

function flattenAllowedTools(skills: SkillToolRule[]): string[] {
  return skills.flatMap((skill) => splitCsv(skill.allowedTools))
}

function flattenDeniedTools(skills: SkillToolRule[]): string[] {
  return skills.flatMap((skill) => splitCsv(skill.deniedTools))
}

function mergeClaudeSettings(rawContent: string | null, draft: LocalConfigDraft): string {
  let existing: Record<string, unknown> = {}
  if (rawContent) {
    try {
      const parsed = JSON.parse(rawContent)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        existing = parsed as Record<string, unknown>
      }
    } catch {
      existing = {}
    }
  }

  const env = Object.fromEntries(
    draft.env.filter((item) => item.key.trim()).map((item) => [item.key.trim(), item.value])
  )

  return `${JSON.stringify(
    {
      ...existing,
      model: draft.model,
      effort: draft.effort,
      customPromptSamples: draft.samples.map((sample) => ({
        name: sample.name,
        template: sample.template
      })),
      permissions: {
        ...((existing.permissions && typeof existing.permissions === 'object'
          ? existing.permissions
          : {}) as Record<string, unknown>),
        allow: flattenAllowedTools(draft.skills),
        ask: splitCsv(draft.claudeAskTools),
        deny: flattenDeniedTools(draft.skills)
      },
      env
    },
    null,
    2
  )}\n`
}

function replaceOrInsertTomlKey(
  content: string,
  section: string | null,
  key: string,
  value: string
): string {
  const lines = content.split(/\r?\n/)
  let currentSection: string | null = null
  let sectionStart = section === null ? 0 : -1
  let sectionEnd = lines.length
  let replaced = false

  for (let index = 0; index < lines.length; index += 1) {
    const sectionMatch = lines[index].match(/^\s*\[([^\]]+)\]\s*$/)
    if (sectionMatch) {
      if (currentSection === section && sectionEnd === lines.length) sectionEnd = index
      currentSection = sectionMatch[1]
      if (currentSection === section) sectionStart = index + 1
      continue
    }

    if (currentSection === section && new RegExp(`^\\s*${key}\\s*=`).test(lines[index])) {
      lines[index] = `${key} = ${value}`
      replaced = true
    }
  }

  if (replaced) return lines.join('\n')

  if (section !== null && sectionStart === -1) {
    const suffix = content.trim() ? '\n\n' : ''
    return `${content.trimEnd()}${suffix}[${section}]\n${key} = ${value}\n`
  }

  const insertIndex = section === null ? lines.findIndex((line) => /^\s*\[/.test(line)) : sectionEnd
  const targetIndex = insertIndex === -1 ? lines.length : insertIndex
  lines.splice(targetIndex, 0, `${key} = ${value}`)
  return lines.join('\n')
}

function mergeCodexConfig(rawContent: string | null, draft: LocalConfigDraft): string {
  let content = rawContent?.trimEnd() ?? ''
  content = replaceOrInsertTomlKey(content, null, 'model', tomlQuote(draft.model))
  content = replaceOrInsertTomlKey(content, null, 'provider', tomlQuote(draft.provider))
  content = replaceOrInsertTomlKey(content, null, 'reasoning_effort', tomlQuote(draft.effort))
  content = replaceOrInsertTomlKey(
    content,
    'skills',
    'allowed_tools',
    tomlArray(flattenAllowedTools(draft.skills))
  )
  content = replaceOrInsertTomlKey(
    content,
    'skills',
    'denied_tools',
    tomlArray(flattenDeniedTools(draft.skills))
  )
  content = replaceOrInsertTomlKey(
    content,
    'samples',
    'templates',
    `[${draft.samples
      .map(
        (sample) => `{ name = ${tomlQuote(sample.name)}, template = ${tomlQuote(sample.template)} }`
      )
      .join(', ')}]`
  )
  return `${content.trimEnd()}\n`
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

function providerForKind(kind: WorkspaceSettingsKind | undefined): AgentSkillProvider | null {
  if (kind === 'codex') return 'codex'
  if (kind === 'claude') return 'claude'
  return null
}

function isSkillSettingItem(kind: WorkspaceSettingsKind | undefined, item: SettingItem): boolean {
  if (kind === 'maek') return true

  if (kind === 'codex') {
    return (
      item.name === '.agents' ||
      item.name.startsWith('.agents/') ||
      item.name === 'skills' ||
      item.name.startsWith('skills/') ||
      item.name === '.agents/skills' ||
      item.name.startsWith('.agents/skills/') ||
      item.name === 'skills.config'
    )
  }

  if (kind === 'claude') {
    return (
      item.name === 'skills' ||
      item.name.startsWith('skills/') ||
      item.name === 'agents' ||
      item.name.startsWith('agents/')
    )
  }

  return false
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

  const visibleSettingsItems = useMemo(
    () => settingsItems.filter((item) => !isSkillSettingItem(settingsDefinition?.kind, item)),
    [settingsDefinition?.kind, settingsItems]
  )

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
        </header>

        {settingsDefinition ? (
          <SpecializedSettingsOverview
            kind={settingsDefinition.kind}
            rootPath={rootPath}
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

        {settingsDefinition?.kind !== 'maek' ? (
          <section className="grid gap-3">
            {visibleSettingsItems.length > 0 ? (
              visibleSettingsItems.map((item) => (
                <SettingPanel
                  key={item.id}
                  item={item}
                  state={
                    readStates[item.id] ??
                    (item.isDir ? { status: 'folder' } : { status: 'loading' })
                  }
                />
              ))
            ) : (
              <div className="border-y border-border-subtle py-4 text-sm text-muted-text">
                No settings files found.
              </div>
            )}
          </section>
        ) : null}
      </div>
    </article>
  )
}

function SpecializedSettingsOverview({
  kind,
  rootPath,
  settingsPath,
  items,
  readStates,
  skills,
  isLoadingSkills,
  skillsError
}: {
  kind: WorkspaceSettingsKind
  rootPath: string | null
  settingsPath: string
  items: SettingItem[]
  readStates: Record<string, SettingReadState>
  skills: AgentSkill[]
  isLoadingSkills: boolean
  skillsError: string | null
}): ReactElement {
  const runtimeSummary = getRuntimeSettingsSummary(kind, items, readStates)

  return (
    <section className="grid gap-4">
      {rootPath && kind === 'maek' ? <MaekWorkspaceDashboard rootPath={rootPath} /> : null}

      {rootPath && (kind === 'codex' || kind === 'claude') ? (
        <LocalConfigDashboard kind={kind} rootPath={rootPath} />
      ) : null}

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

function MaekWorkspaceDashboard({ rootPath }: { rootPath: string }): ReactElement {
  const { showToast } = useToast()
  const [state, setState] = useState<MaekDashboardState | null>(null)
  const [isSavingConfig, setIsSavingConfig] = useState(false)
  const [isWorking, setIsWorking] = useState(false)
  const maekDir = join(rootPath, '.maek')
  const configPath = join(maekDir, 'config.json')
  const folderName = basename(rootPath)

  useEffect(() => {
    let cancelled = false
    setState(null)

    void Promise.all([
      window.api.readFile(configPath),
      window.api.loadTabSession(rootPath),
      window.api.loadRecentFiles(rootPath),
      window.api.loadFolderAppearance(rootPath)
    ]).then(([configResult, tabsResult, recentsResult, folderAppearanceResult]) => {
      if (cancelled) return

      let config = defaultMaekConfig(rootPath)
      let rawConfig: string | null = null
      let configExists = false
      let configError: string | null = null

      if (configResult.success && configResult.kind !== 'unsupported') {
        configExists = true
        rawConfig = configResult.content
        try {
          const parsed = JSON.parse(configResult.content) as Partial<MaekWorkspaceConfig>
          config = {
            version: typeof parsed.version === 'number' ? parsed.version : 1,
            name: basename(rootPath),
            createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
            ...(typeof parsed.description === 'string' ? { description: parsed.description } : {})
          }
        } catch (err) {
          configError = err instanceof Error ? err.message : 'Failed to parse config.json'
        }
      } else if (configResult.success && configResult.kind === 'unsupported') {
        configExists = true
        configError = 'config.json is not readable as text'
      }

      setState({
        config,
        rawConfig,
        configExists,
        configError,
        tabs: tabsResult.success ? tabsResult.session : null,
        tabsError: tabsResult.success ? null : tabsResult.error,
        recents: recentsResult.success ? recentsResult.data : defaultRecentFiles(),
        recentsError: recentsResult.success ? null : recentsResult.error,
        folderAppearance: folderAppearanceResult.success
          ? folderAppearanceResult.data
          : defaultFolderAppearance(),
        folderAppearanceError: folderAppearanceResult.success ? null : folderAppearanceResult.error
      })
    })

    return () => {
      cancelled = true
    }
  }, [configPath, rootPath])

  const updateConfig = (patch: Partial<MaekWorkspaceConfig>): void => {
    setState((current) =>
      current ? { ...current, config: { ...current.config, ...patch } } : current
    )
  }

  const ensureMaekDir = async (): Promise<boolean> => {
    const createResult = await window.api.createFolder(maekDir)
    if (!createResult.success && !/exist/i.test(createResult.error)) {
      showToast(createResult.error, 'error')
      return false
    }
    return true
  }

  const handleSaveConfig = async (): Promise<void> => {
    if (!state) return
    setIsSavingConfig(true)
    try {
      if (!(await ensureMaekDir())) return
      const content = mergeMaekConfig(state.rawConfig, {
        ...state.config,
        name: folderName
      })
      const result = await window.api.writeFile(configPath, content)
      if (!result.success) {
        showToast(result.error, 'error')
        return
      }
      setState({ ...state, rawConfig: content, configExists: true, configError: null })
      showToast('Saved workspace settings', 'success')
    } finally {
      setIsSavingConfig(false)
    }
  }

  const handleClearRecents = async (): Promise<void> => {
    if (!state) return
    setIsWorking(true)
    try {
      const next = defaultRecentFiles()
      const result = await window.api.saveRecentFiles(rootPath, next)
      if (!result.success) {
        showToast(result.error, 'error')
        return
      }
      setState({ ...state, recents: next, recentsError: null })
      showToast('Cleared recent files', 'success')
    } finally {
      setIsWorking(false)
    }
  }

  const handleRemoveRecent = async (filePath: string): Promise<void> => {
    if (!state) return
    const entries = { ...state.recents.entries }
    delete entries[filePath]
    const next = { ...state.recents, entries }
    const result = await window.api.saveRecentFiles(rootPath, next)
    if (!result.success) {
      showToast(result.error, 'error')
      return
    }
    setState({ ...state, recents: next, recentsError: null })
  }

  const handleResetFolderAppearance = async (): Promise<void> => {
    if (!state) return
    setIsWorking(true)
    try {
      const next = defaultFolderAppearance()
      const result = await window.api.saveFolderAppearance(rootPath, next)
      if (!result.success) {
        showToast(result.error, 'error')
        return
      }
      setState({ ...state, folderAppearance: next, folderAppearanceError: null })
      showToast('Reset folder appearance', 'success')
    } finally {
      setIsWorking(false)
    }
  }

  const handleClearSavedTabs = async (): Promise<void> => {
    if (!state) return
    setIsWorking(true)
    try {
      const next = emptyTabSession()
      const result = await window.api.saveTabSession(rootPath, next)
      if (!result.success) {
        showToast(result.error, 'error')
        return
      }
      setState({ ...state, tabs: next, tabsError: null })
      showToast('Cleared saved tab session', 'success')
    } finally {
      setIsWorking(false)
    }
  }

  const recentEntries = state
    ? Object.entries(state.recents.entries)
        .sort(([, a], [, b]) => b.lastOpenedAt - a.lastOpenedAt)
        .slice(0, 8)
    : []
  const folderAppearanceCount = state ? Object.keys(state.folderAppearance.folders).length : 0
  const tabCount = state?.tabs?.tabs.length ?? 0
  const groupCount = state?.tabs?.tabGroups?.length ?? 0

  return (
    <div className="border border-border-subtle bg-surface">
      <div className="flex items-start justify-between gap-4 border-b border-border-subtle px-4 py-3">
        <div>
          <h2 className="text-base font-semibold text-neutral-ink">Maek Workspace Settings</h2>
          <p className="mt-1 font-mono text-xs text-muted-text">.maek/config.json</p>
          {!state ? (
            <p className="mt-2 text-xs text-muted-text">Loading workspace state</p>
          ) : state.configError ? (
            <p className="mt-2 text-xs text-maek-red">
              config.json parse failed. Saving will rewrite managed metadata.
            </p>
          ) : !state.configExists ? (
            <p className="mt-2 text-xs text-muted-text">
              config.json not found. Save will create it in this workspace.
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={handleSaveConfig}
          disabled={!state || isSavingConfig}
          className="shrink-0 border border-border-subtle px-3 py-1.5 text-sm text-neutral-ink transition-colors hover:bg-surface-muted disabled:opacity-50"
        >
          {isSavingConfig ? 'Saving' : 'Save'}
        </button>
      </div>

      <div className="grid gap-5 px-4 py-4">
        <section className="grid gap-3 md:grid-cols-2">
          <LabeledField label="Folder Name">
            <input
              value={folderName}
              readOnly
              className="h-9 w-full border border-input-border bg-surface-muted px-3 text-sm text-muted-text outline-none"
            />
          </LabeledField>
          <LabeledField label="Created">
            <input
              value={state ? new Date(state.config.createdAt).toLocaleString() : ''}
              readOnly
              className="h-9 w-full border border-input-border bg-surface-muted px-3 text-sm text-muted-text outline-none"
            />
          </LabeledField>
          <div className="md:col-span-2">
            <LabeledField label="Description">
              <textarea
                value={state?.config.description ?? ''}
                onChange={(event) => updateConfig({ description: event.target.value })}
                className="min-h-20 w-full resize-y border border-input-border bg-input-bg px-3 py-2 text-sm leading-5 text-neutral-ink outline-none focus:border-maek-red"
                placeholder="Optional workspace description"
              />
            </LabeledField>
          </div>
        </section>

        <section className="grid gap-3 md:grid-cols-3">
          <WorkspaceStateCard
            title="Saved Tabs"
            value={`${tabCount} tabs`}
            detail={`${groupCount} groups`}
            error={state?.tabsError}
            actionLabel="Clear Saved Tabs"
            disabled={!state || isWorking}
            onAction={handleClearSavedTabs}
          />
          <WorkspaceStateCard
            title="Recent Files"
            value={`${Object.keys(state?.recents.entries ?? {}).length} files`}
            detail="Search ranking data"
            error={state?.recentsError}
            actionLabel="Clear Recents"
            disabled={!state || isWorking}
            onAction={handleClearRecents}
          />
          <WorkspaceStateCard
            title="Folder Appearance"
            value={`${folderAppearanceCount} folders`}
            detail="Custom icons and colors"
            error={state?.folderAppearanceError}
            actionLabel="Reset Appearance"
            disabled={!state || isWorking}
            onAction={handleResetFolderAppearance}
          />
        </section>

        <section className="grid gap-3">
          <h3 className="text-xs font-medium uppercase text-muted-text">Recent Files</h3>
          {recentEntries.length === 0 ? (
            <div className="border border-border-subtle px-3 py-3 text-sm text-muted-text">
              No recent files tracked.
            </div>
          ) : (
            <div className="grid gap-1 border border-border-subtle">
              {recentEntries.map(([filePath, entry]) => (
                <div
                  key={filePath}
                  className="grid grid-cols-[1fr_auto_auto] items-center gap-3 border-b border-border-subtle px-3 py-2 last:border-b-0"
                >
                  <div className="min-w-0">
                    <div className="truncate font-mono text-xs text-neutral-ink">{filePath}</div>
                    <div className="mt-1 text-[11px] text-muted-text">
                      Opened {entry.openCount} times ·{' '}
                      {new Date(entry.lastOpenedAt).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveRecent(filePath)}
                    className="border border-border-subtle px-2 py-1 text-xs text-muted-text transition-colors hover:text-maek-red"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

function WorkspaceStateCard({
  title,
  value,
  detail,
  error,
  actionLabel,
  disabled,
  onAction
}: {
  title: string
  value: string
  detail: string
  error?: string | null
  actionLabel: string
  disabled: boolean
  onAction: () => void
}): ReactElement {
  return (
    <div className="grid gap-3 border border-border-subtle px-3 py-3">
      <div>
        <div className="text-xs font-medium uppercase text-muted-text">{title}</div>
        <div className="mt-2 text-sm font-medium text-neutral-ink">{value}</div>
        <div className="mt-1 text-xs text-muted-text">{error ?? detail}</div>
      </div>
      <button
        type="button"
        onClick={onAction}
        disabled={disabled}
        className="justify-self-start border border-border-subtle px-2.5 py-1 text-xs text-muted-text transition-colors hover:text-neutral-ink disabled:opacity-50"
      >
        {actionLabel}
      </button>
    </div>
  )
}

function LocalConfigDashboard({
  kind,
  rootPath
}: {
  kind: ConfigProviderKind
  rootPath: string
}): ReactElement {
  const { showToast } = useToast()
  const [loaded, setLoaded] = useState<LoadedLocalConfig | null>(null)
  const [draft, setDraft] = useState<LocalConfigDraft>(() => defaultLocalConfigDraft(kind))
  const [isSaving, setIsSaving] = useState(false)
  const settingsDir = join(rootPath, kind === 'codex' ? '.codex' : '.claude')
  const settingsFile = join(settingsDir, kind === 'codex' ? 'config.toml' : 'settings.json')
  const fileLabel = kind === 'codex' ? '.codex/config.toml' : '.claude/settings.json'

  useEffect(() => {
    let cancelled = false
    setLoaded(null)
    setDraft(defaultLocalConfigDraft(kind))

    void window.api.readFile(settingsFile).then((result) => {
      if (cancelled) return

      if (!result.success) {
        const nextLoaded = {
          exists: false,
          rawContent: null,
          error: null,
          draft: defaultLocalConfigDraft(kind)
        }
        setLoaded(nextLoaded)
        setDraft(nextLoaded.draft)
        return
      }

      if (result.kind === 'unsupported') {
        const nextLoaded = {
          exists: true,
          rawContent: null,
          error: 'Configuration file is not readable as text',
          draft: defaultLocalConfigDraft(kind)
        }
        setLoaded(nextLoaded)
        setDraft(nextLoaded.draft)
        return
      }

      try {
        const nextLoaded =
          kind === 'codex' ? parseCodexConfig(result.content) : parseClaudeConfig(result.content)
        setLoaded(nextLoaded)
        setDraft(nextLoaded.draft)
      } catch (err) {
        const nextLoaded = {
          exists: true,
          rawContent: result.content,
          error: err instanceof Error ? err.message : 'Failed to parse configuration',
          draft: defaultLocalConfigDraft(kind)
        }
        setLoaded(nextLoaded)
        setDraft(nextLoaded.draft)
      }
    })

    return () => {
      cancelled = true
    }
  }, [kind, settingsFile])

  const updateDraft = (patch: Partial<LocalConfigDraft>): void => {
    setDraft((current) => ({ ...current, ...patch }))
  }

  const handleSave = async (): Promise<void> => {
    setIsSaving(true)
    try {
      const createResult = await window.api.createFolder(settingsDir)
      if (!createResult.success && !/exist/i.test(createResult.error)) {
        showToast(createResult.error, 'error')
        return
      }

      const content =
        kind === 'codex'
          ? mergeCodexConfig(loaded?.rawContent ?? null, draft)
          : mergeClaudeSettings(loaded?.rawContent ?? null, draft)
      const writeResult = await window.api.writeFile(settingsFile, content)
      if (!writeResult.success) {
        showToast(writeResult.error, 'error')
        return
      }

      setLoaded({ exists: true, rawContent: content, error: null, draft })
      showToast(`Saved ${fileLabel}`, 'success')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="border border-border-subtle bg-surface">
      <div className="flex items-start justify-between gap-4 border-b border-border-subtle px-4 py-3">
        <div>
          <h2 className="text-base font-semibold text-neutral-ink">
            {kind === 'codex' ? 'Codex Local Configuration' : 'Claude Local Configuration'}
          </h2>
          <p className="mt-1 font-mono text-xs text-muted-text">{fileLabel}</p>
          {!loaded ? (
            <p className="mt-2 text-xs text-muted-text">Loading local configuration</p>
          ) : loaded.error ? (
            <p className="mt-2 text-xs text-maek-red">
              Parse failed. Saving will rewrite managed keys and preserve readable content where
              possible.
            </p>
          ) : !loaded.exists ? (
            <p className="mt-2 text-xs text-muted-text">
              File not found. Save will create it in this workspace.
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={!loaded || isSaving}
          className="shrink-0 border border-border-subtle px-3 py-1.5 text-sm text-neutral-ink transition-colors hover:bg-surface-muted disabled:opacity-50"
        >
          {isSaving ? 'Saving' : 'Save'}
        </button>
      </div>

      <div className="grid gap-5 px-4 py-4">
        <section className="grid gap-3 md:grid-cols-3">
          <LabeledField label="Model">
            <select
              value={draft.model}
              onChange={(event) => updateDraft({ model: event.target.value })}
              className="h-9 w-full border border-input-border bg-input-bg px-3 text-sm text-neutral-ink outline-none focus:border-maek-red"
            >
              <option value="">Not configured</option>
              {MODEL_OPTIONS.map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </select>
          </LabeledField>

          {kind === 'codex' ? (
            <LabeledField label="Provider">
              <input
                value={draft.provider}
                onChange={(event) => updateDraft({ provider: event.target.value })}
                className="h-9 w-full border border-input-border bg-input-bg px-3 text-sm text-neutral-ink outline-none focus:border-maek-red"
                placeholder="openai"
              />
            </LabeledField>
          ) : null}

          <LabeledField label="Reasoning Effort">
            <div className="grid grid-cols-4 border border-border-subtle">
              {EFFORT_OPTIONS.map((effort) => (
                <button
                  key={effort}
                  type="button"
                  onClick={() => updateDraft({ effort })}
                  className={cn(
                    'px-2 py-2 text-xs capitalize transition-colors',
                    draft.effort === effort
                      ? 'bg-neutral-ink text-surface'
                      : 'text-muted-text hover:text-neutral-ink'
                  )}
                >
                  {effort}
                </button>
              ))}
            </div>
          </LabeledField>
        </section>

        <SamplesEditor samples={draft.samples} onChange={(samples) => updateDraft({ samples })} />

        <SkillRulesEditor rules={draft.skills} onChange={(skills) => updateDraft({ skills })} />

        {kind === 'claude' ? (
          <section className="grid gap-3">
            <h3 className="text-xs font-medium uppercase text-muted-text">Claude Permissions</h3>
            <LabeledField label="Ask Tools">
              <input
                value={draft.claudeAskTools}
                onChange={(event) => updateDraft({ claudeAskTools: event.target.value })}
                className="h-9 w-full border border-input-border bg-input-bg px-3 text-sm text-neutral-ink outline-none focus:border-maek-red"
                placeholder="Comma-separated tools"
              />
            </LabeledField>
            <EnvEditor env={draft.env} onChange={(env) => updateDraft({ env })} />
          </section>
        ) : null}
      </div>
    </div>
  )
}

function LabeledField({
  label,
  children
}: {
  label: string
  children: React.ReactNode
}): ReactElement {
  return (
    <label className="grid gap-1.5">
      <span className="text-[11px] uppercase text-muted-text">{label}</span>
      {children}
    </label>
  )
}

function SamplesEditor({
  samples,
  onChange
}: {
  samples: PromptSample[]
  onChange: (samples: PromptSample[]) => void
}): ReactElement {
  const updateSample = (id: string, patch: Partial<PromptSample>): void => {
    onChange(samples.map((sample) => (sample.id === id ? { ...sample, ...patch } : sample)))
  }

  return (
    <section className="grid gap-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-medium uppercase text-muted-text">Samples</h3>
        <button
          type="button"
          onClick={() =>
            onChange([
              ...samples,
              { id: createDraftId('sample'), name: `Sample ${samples.length + 1}`, template: '' }
            ])
          }
          className="border border-border-subtle px-2.5 py-1 text-xs text-muted-text transition-colors hover:text-neutral-ink"
        >
          Add Sample
        </button>
      </div>

      {samples.length === 0 ? (
        <div className="border border-border-subtle px-3 py-3 text-sm text-muted-text">
          No samples configured.
        </div>
      ) : (
        <div className="grid gap-2">
          {samples.map((sample) => (
            <div key={sample.id} className="grid gap-2 border border-border-subtle px-3 py-3">
              <div className="flex gap-2">
                <input
                  value={sample.name}
                  onChange={(event) => updateSample(sample.id, { name: event.target.value })}
                  className="h-8 min-w-0 flex-1 border border-input-border bg-input-bg px-2 text-sm text-neutral-ink outline-none focus:border-maek-red"
                  placeholder="Sample name"
                />
                <button
                  type="button"
                  onClick={() => onChange(samples.filter((item) => item.id !== sample.id))}
                  className="border border-border-subtle px-2.5 py-1 text-xs text-muted-text transition-colors hover:text-maek-red"
                >
                  Delete
                </button>
              </div>
              <textarea
                value={sample.template}
                onChange={(event) => updateSample(sample.id, { template: event.target.value })}
                className="min-h-20 resize-y border border-input-border bg-input-bg px-3 py-2 font-mono text-xs leading-5 text-neutral-ink outline-none focus:border-maek-red"
                placeholder="Prompt template"
              />
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function SkillRulesEditor({
  rules,
  onChange
}: {
  rules: SkillToolRule[]
  onChange: (rules: SkillToolRule[]) => void
}): ReactElement {
  const updateRule = (id: string, patch: Partial<SkillToolRule>): void => {
    onChange(rules.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)))
  }

  return (
    <section className="grid gap-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-medium uppercase text-muted-text">Skills</h3>
        <button
          type="button"
          onClick={() =>
            onChange([
              ...rules,
              {
                id: createDraftId('skill'),
                name: `Skill ${rules.length + 1}`,
                allowedTools: '',
                deniedTools: ''
              }
            ])
          }
          className="border border-border-subtle px-2.5 py-1 text-xs text-muted-text transition-colors hover:text-neutral-ink"
        >
          Add Skill Rule
        </button>
      </div>

      {rules.length === 0 ? (
        <div className="border border-border-subtle px-3 py-3 text-sm text-muted-text">
          No skill tool rules configured.
        </div>
      ) : (
        <div className="grid gap-2">
          {rules.map((rule) => (
            <div key={rule.id} className="grid gap-2 border border-border-subtle px-3 py-3">
              <div className="flex gap-2">
                <input
                  value={rule.name}
                  onChange={(event) => updateRule(rule.id, { name: event.target.value })}
                  className="h-8 min-w-0 flex-1 border border-input-border bg-input-bg px-2 text-sm text-neutral-ink outline-none focus:border-maek-red"
                  placeholder="Skill name"
                />
                <button
                  type="button"
                  onClick={() => onChange(rules.filter((item) => item.id !== rule.id))}
                  className="border border-border-subtle px-2.5 py-1 text-xs text-muted-text transition-colors hover:text-maek-red"
                >
                  Delete
                </button>
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                <LabeledField label="Allowed Tools">
                  <input
                    value={rule.allowedTools}
                    onChange={(event) => updateRule(rule.id, { allowedTools: event.target.value })}
                    className="h-8 w-full border border-input-border bg-input-bg px-2 text-sm text-neutral-ink outline-none focus:border-maek-red"
                    placeholder="Read, Edit, Bash"
                  />
                </LabeledField>
                <LabeledField label="Denied Tools">
                  <input
                    value={rule.deniedTools}
                    onChange={(event) => updateRule(rule.id, { deniedTools: event.target.value })}
                    className="h-8 w-full border border-input-border bg-input-bg px-2 text-sm text-neutral-ink outline-none focus:border-maek-red"
                    placeholder="WebFetch, Bash(rm:*)"
                  />
                </LabeledField>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function EnvEditor({
  env,
  onChange
}: {
  env: LocalConfigDraft['env']
  onChange: (env: LocalConfigDraft['env']) => void
}): ReactElement {
  const updateEnv = (id: string, patch: Partial<LocalConfigDraft['env'][number]>): void => {
    onChange(env.map((item) => (item.id === id ? { ...item, ...patch } : item)))
  }

  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between">
        <h4 className="text-[11px] uppercase text-muted-text">Env</h4>
        <button
          type="button"
          onClick={() => onChange([...env, { id: createDraftId('env'), key: '', value: '' }])}
          className="border border-border-subtle px-2.5 py-1 text-xs text-muted-text transition-colors hover:text-neutral-ink"
        >
          Add Env
        </button>
      </div>
      {env.map((item) => (
        <div key={item.id} className="grid gap-2 md:grid-cols-[1fr_1fr_auto]">
          <input
            value={item.key}
            onChange={(event) => updateEnv(item.id, { key: event.target.value })}
            className="h-8 border border-input-border bg-input-bg px-2 text-sm text-neutral-ink outline-none focus:border-maek-red"
            placeholder="KEY"
          />
          <input
            value={item.value}
            onChange={(event) => updateEnv(item.id, { value: event.target.value })}
            className="h-8 border border-input-border bg-input-bg px-2 text-sm text-neutral-ink outline-none focus:border-maek-red"
            placeholder="value"
          />
          <button
            type="button"
            onClick={() => onChange(env.filter((candidate) => candidate.id !== item.id))}
            className="border border-border-subtle px-2.5 py-1 text-xs text-muted-text transition-colors hover:text-maek-red"
          >
            Delete
          </button>
        </div>
      ))}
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
  const [selectedSkillPath, setSelectedSkillPath] = useState<string | null>(null)
  const [skillFileStates, setSkillFileStates] = useState<Record<string, SettingReadState>>({})
  const selectedSkill =
    workspaceSkills.find((skill) => skill.skillPath === selectedSkillPath) ?? workspaceSkills[0]
  const selectedFiles = useMemo(
    () =>
      selectedSkill
        ? [
            {
              path: selectedSkill.skillPath,
              relativePath: 'SKILL.md',
              kind: 'file' as const
            },
            ...selectedSkill.supportFiles
          ]
        : [],
    [selectedSkill]
  )

  const handleOpenSkill = (skill: AgentSkill): void => {
    void resolveTabOpenPayload(skill.skillPath).then((payload) => {
      if (!payload) return
      useTabStore
        .getState()
        .openTab(skill.skillPath, basename(skill.skillPath), skill.name, payload, false)
    })
  }

  useEffect(() => {
    if (!selectedSkill) return
    setSelectedSkillPath(selectedSkill.skillPath)
  }, [selectedSkill])

  useEffect(() => {
    let cancelled = false
    const files = selectedFiles.filter((file) => file.kind === 'file')

    void Promise.all(
      files.map(async (file) => {
        const result = await window.api.readFile(file.path)
        if (cancelled) return

        setSkillFileStates((current) => {
          if (!result.success) {
            return { ...current, [file.path]: { status: 'error', error: result.error } }
          }

          if (result.kind === 'unsupported') {
            return {
              ...current,
              [file.path]: {
                status: 'unsupported',
                size: result.size,
                mime: result.mime,
                isBinary: result.isBinary
              }
            }
          }

          return {
            ...current,
            [file.path]: {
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
  }, [selectedFiles])

  return (
    <div className="border border-border-subtle bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-4 py-3">
        <h3 className="text-sm font-medium text-neutral-ink">Skills</h3>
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

        {workspaceSkills.length > 0 ? (
          <div className="grid gap-3 lg:grid-cols-[minmax(180px,260px)_1fr]">
            <div className="grid content-start gap-1">
              {workspaceSkills.map((skill) => {
                const isSelected = selectedSkill?.skillPath === skill.skillPath
                return (
                  <button
                    key={skill.skillPath}
                    type="button"
                    onClick={() => setSelectedSkillPath(skill.skillPath)}
                    className={[
                      'border px-3 py-2 text-left transition-colors',
                      isSelected
                        ? 'border-neutral-ink bg-surface-muted text-neutral-ink'
                        : 'border-border-subtle text-muted-text hover:text-neutral-ink'
                    ].join(' ')}
                  >
                    <span className="block truncate text-sm font-medium">{skill.name}</span>
                    <span className="mt-1 block truncate font-mono text-[11px]">{skill.scope}</span>
                  </button>
                )
              })}
            </div>

            {selectedSkill ? (
              <SkillDetail
                skill={selectedSkill}
                files={selectedFiles}
                fileStates={skillFileStates}
                onOpenSkill={() => handleOpenSkill(selectedSkill)}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}

function SkillDetail({
  skill,
  files,
  fileStates,
  onOpenSkill
}: {
  skill: AgentSkill
  files: Array<{ path: string; relativePath: string; kind: 'file' | 'directory' }>
  fileStates: Record<string, SettingReadState>
  onOpenSkill: () => void
}): ReactElement {
  return (
    <div className="min-w-0 border border-border-subtle">
      <div className="border-b border-border-subtle px-3 py-3">
        <div className="flex items-start justify-between gap-3">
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
              {skill.directoryPath}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenSkill}
            className="shrink-0 border border-border-subtle px-2.5 py-1.5 text-xs text-muted-text transition-colors hover:text-neutral-ink"
          >
            Open SKILL.md
          </button>
        </div>
      </div>

      <div className="grid gap-3 px-3 py-3">
        {files.map((file) => (
          <SkillFilePanel
            key={file.path}
            file={file}
            state={fileStates[file.path]}
            onOpen={file.relativePath === 'SKILL.md' ? onOpenSkill : undefined}
          />
        ))}
      </div>
    </div>
  )
}

function SkillFilePanel({
  file,
  state,
  onOpen
}: {
  file: { path: string; relativePath: string; kind: 'file' | 'directory' }
  state: SettingReadState | undefined
  onOpen?: () => void
}): ReactElement {
  if (file.kind === 'directory') {
    return (
      <div className="border border-border-subtle px-3 py-2">
        <div className="truncate font-mono text-xs text-neutral-ink">{file.relativePath}</div>
        <div className="mt-1 text-xs text-muted-text">Folder</div>
      </div>
    )
  }

  const resolvedState = state ?? { status: 'loading' }
  return (
    <div className="border border-border-subtle">
      <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-3 py-2">
        {onOpen ? (
          <button
            type="button"
            onClick={onOpen}
            className="min-w-0 truncate font-mono text-xs text-neutral-ink transition-colors hover:text-maek-red"
          >
            {file.relativePath}
          </button>
        ) : (
          <div className="truncate font-mono text-xs text-neutral-ink">{file.relativePath}</div>
        )}
        <div className="shrink-0 font-mono text-[11px] text-muted-text">
          {statusLabel(resolvedState)}
        </div>
      </div>
      <div className="px-3 py-3">
        {resolvedState.status === 'loading' ? (
          <div className="text-sm text-muted-text">Loading</div>
        ) : resolvedState.status === 'error' ? (
          <div className="text-sm text-maek-red">{resolvedState.error}</div>
        ) : resolvedState.status === 'unsupported' ? (
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <Detail
              label="Type"
              value={resolvedState.isBinary ? 'Binary file' : 'Unsupported file'}
            />
            <Detail label="MIME" value={resolvedState.mime ?? 'Unknown'} />
            <Detail label="Size" value={formatBytes(resolvedState.size)} />
          </dl>
        ) : resolvedState.status === 'ready' ? (
          <pre className="max-h-96 overflow-auto whitespace-pre-wrap border border-border-subtle bg-surface-muted p-3 font-mono text-xs leading-5 text-neutral-ink">
            {previewText(resolvedState.content)}
          </pre>
        ) : null}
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

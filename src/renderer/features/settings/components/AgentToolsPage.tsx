import { useState, type ReactElement } from 'react'
import {
  Bot,
  Brain,
  Check,
  ChevronDown,
  Code2,
  FileCode2,
  Folder,
  GitBranch,
  KeyRound,
  Lock,
  Puzzle,
  Server,
  Shield,
  Sparkles
} from 'lucide-react'
import { cn } from '@renderer/lib/utils'

type AgentTool = 'codex' | 'claude'
type CodexScope = 'global' | 'project'
type ClaudeScope = 'user' | 'project' | 'local'

interface ToggleOption<T extends string> {
  id: T
  label: string
}

const CODEX_SCOPES: ToggleOption<CodexScope>[] = [
  { id: 'global', label: 'Global' },
  { id: 'project', label: 'Project' }
]

const CLAUDE_SCOPES: ToggleOption<ClaudeScope>[] = [
  { id: 'user', label: 'User' },
  { id: 'project', label: 'Project' },
  { id: 'local', label: 'Local' }
]

const codexScopePath: Record<CodexScope, string> = {
  global: '~/.codex/config.toml',
  project: '.codex/config.toml'
}

const claudeScopePath: Record<ClaudeScope, string> = {
  user: '~/.claude/settings.json',
  project: '.claude/settings.json',
  local: '.claude/settings.local.json'
}

const codexModelSettings = [
  { label: 'Default model', value: 'gpt-5.3-codex', control: 'Searchable model selector' },
  { label: 'Reasoning effort', value: 'low / medium / high / xhigh', control: 'Segmented control' },
  { label: 'Reasoning summary', value: 'auto / concise / detailed / none', control: 'Dropdown' },
  { label: 'Plan mode effort', value: 'Optional override', control: 'Advanced selector' }
]

const codexSections = [
  {
    icon: Shield,
    title: 'Approvals and sandbox',
    description: 'Approval policy, sandbox mode, writable roots, and web access.',
    fields: ['approval_policy', 'sandbox_mode', 'sandbox_workspace_write', 'web_search']
  },
  {
    icon: KeyRound,
    title: 'Providers',
    description: 'OpenAI-compatible providers, base URLs, auth env keys, and retry settings.',
    fields: ['model_provider', 'model_providers.<id>', 'env_key', 'request_max_retries']
  },
  {
    icon: Server,
    title: 'MCP servers',
    description: 'Named MCP servers with stdio or HTTP transport settings.',
    fields: ['mcp_servers.<id>', 'command', 'url', 'env']
  },
  {
    icon: Sparkles,
    title: 'Skills',
    description: 'Skill directories and visibility rules loaded by Codex.',
    fields: ['skills.config', 'enabled', 'path', 'description']
  }
]

const claudeSections = [
  {
    icon: Brain,
    title: 'Model and thinking',
    description: 'Default model, thinking mode, available models, and model overrides.',
    fields: ['model', 'effortLevel', 'alwaysThinkingEnabled', 'availableModels']
  },
  {
    icon: Lock,
    title: 'Permissions',
    description: 'Allow, ask, and deny rules plus default permission mode.',
    fields: ['permissions.defaultMode', 'permissions.allow', 'permissions.ask', 'permissions.deny']
  },
  {
    icon: Puzzle,
    title: 'Skills and plugins',
    description: 'Reusable skills, enabled plugins, and marketplace sources.',
    fields: ['enabledPlugins', 'extraKnownMarketplaces', 'skills/<name>/SKILL.md']
  },
  {
    icon: GitBranch,
    title: 'Subagents and worktrees',
    description: 'Agent definitions, model routing, tools, and worktree defaults.',
    fields: ['agents/*.md', 'agent', 'worktree.baseRef', 'worktree.sparsePaths']
  }
]

const claudeDirectoryItems = [
  { path: 'CLAUDE.md', purpose: 'Project or global instructions loaded every session' },
  { path: 'settings.json', purpose: 'Permissions, hooks, environment, and model defaults' },
  { path: 'settings.local.json', purpose: 'Personal project overrides kept out of git' },
  { path: '.mcp.json', purpose: 'Team-shared project MCP servers' },
  {
    path: 'skills/<name>/SKILL.md',
    purpose: 'Reusable prompts invoked with /name or automatically'
  },
  { path: 'agents/*.md', purpose: 'Subagents with their own prompt, tools, and model' }
]

function ScopeToggle<T extends string>({
  value,
  options,
  onChange
}: {
  value: T
  options: ToggleOption<T>[]
  onChange: (value: T) => void
}): ReactElement {
  return (
    <div className="inline-flex items-center rounded-lg border border-[var(--color-input-border)] bg-[var(--color-input-bg)] p-0.5">
      {options.map((option) => (
        <button
          key={option.id}
          onClick={() => onChange(option.id)}
          className={cn(
            'px-2.5 py-1 rounded-md text-xs transition-colors',
            value === option.id
              ? 'bg-surface-overlay text-neutral-ink font-medium'
              : 'text-muted-text hover:text-neutral-ink'
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

function FieldPill({ children }: { children: string }): ReactElement {
  return (
    <span className="inline-flex items-center rounded-md border border-[var(--glass-border)] px-2 py-0.5 text-[11px] text-muted-text">
      {children}
    </span>
  )
}

function SectionCard({
  icon: Icon,
  title,
  description,
  fields
}: {
  icon: typeof Bot
  title: string
  description: string
  fields: string[]
}): ReactElement {
  return (
    <div className="rounded-lg border border-[var(--glass-border)] bg-surface-overlay/40 p-3">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface-overlay text-muted-text">
          <Icon className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-medium text-neutral-ink">{title}</h4>
          <p className="mt-1 text-xs leading-5 text-muted-text">{description}</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {fields.map((field) => (
              <FieldPill key={field}>{field}</FieldPill>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function PreviewSelect({ label, value }: { label: string; value: string }): ReactElement {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-sm text-neutral-ink">{label}</span>
      <button
        className={cn(
          'flex min-w-[180px] items-center justify-between gap-2 rounded-lg border border-[var(--color-input-border)]',
          'bg-[var(--color-input-bg)] px-3 py-1.5 text-sm text-neutral-ink transition-colors hover:bg-[var(--color-overlay-bg-strong)]'
        )}
      >
        <span className="truncate">{value}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-text" />
      </button>
    </div>
  )
}

function CodexPanel(): ReactElement {
  const [scope, setScope] = useState<CodexScope>('global')

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-xs text-muted-text uppercase tracking-wider">Codex</h3>
          <p className="mt-2 text-sm leading-6 text-neutral-ink">
            Manage the TOML configuration Codex reads for models, approvals, sandboxing, providers,
            MCP servers, and skills.
          </p>
        </div>
        <ScopeToggle value={scope} options={CODEX_SCOPES} onChange={setScope} />
      </div>

      <div className="rounded-lg border border-[var(--glass-border)] bg-surface-overlay/40 p-3">
        <div className="flex items-center gap-2 text-sm text-neutral-ink">
          <FileCode2 className="h-4 w-4 text-muted-text" />
          <span>{codexScopePath[scope]}</span>
        </div>
        <p className="mt-2 text-xs leading-5 text-muted-text">
          Project settings override global settings after the project is trusted. Raw TOML editing
          should include the Codex schema comment when available.
        </p>
      </div>

      <section>
        <h3 className="mb-4 text-xs text-muted-text uppercase tracking-wider">Model defaults</h3>
        <div className="space-y-3">
          {codexModelSettings.map((setting) => (
            <div key={setting.label} className="rounded-lg border border-[var(--glass-border)] p-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-neutral-ink">{setting.label}</p>
                  <p className="mt-1 text-xs text-muted-text">{setting.control}</p>
                </div>
                <FieldPill>{setting.value}</FieldPill>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h3 className="mb-4 text-xs text-muted-text uppercase tracking-wider">
          Configuration groups
        </h3>
        <div className="grid grid-cols-2 gap-3">
          {codexSections.map((section) => (
            <SectionCard key={section.title} {...section} />
          ))}
        </div>
      </section>
    </div>
  )
}

function ClaudePanel(): ReactElement {
  const [scope, setScope] = useState<ClaudeScope>('project')

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-xs text-muted-text uppercase tracking-wider">Claude Code</h3>
          <p className="mt-2 text-sm leading-6 text-neutral-ink">
            Manage Claude Code settings by scope, with separate views for JSON settings, memory
            files, skills, plugins, MCP servers, and subagents.
          </p>
        </div>
        <ScopeToggle value={scope} options={CLAUDE_SCOPES} onChange={setScope} />
      </div>

      <div className="rounded-lg border border-[var(--glass-border)] bg-surface-overlay/40 p-3">
        <div className="flex items-center gap-2 text-sm text-neutral-ink">
          <FileCode2 className="h-4 w-4 text-muted-text" />
          <span>{claudeScopePath[scope]}</span>
        </div>
        <p className="mt-2 text-xs leading-5 text-muted-text">
          Managed settings and CLI flags can override these files. Array settings such as permission
          rules merge across scopes.
        </p>
      </div>

      <section>
        <h3 className="mb-4 text-xs text-muted-text uppercase tracking-wider">Session defaults</h3>
        <div className="space-y-3">
          <PreviewSelect label="Model" value="sonnet" />
          <PreviewSelect label="Thinking" value="On by default" />
          <PreviewSelect label="Permission mode" value="acceptEdits" />
        </div>
      </section>

      <section>
        <h3 className="mb-4 text-xs text-muted-text uppercase tracking-wider">
          Configuration groups
        </h3>
        <div className="grid grid-cols-2 gap-3">
          {claudeSections.map((section) => (
            <SectionCard key={section.title} {...section} />
          ))}
        </div>
      </section>

      <section>
        <h3 className="mb-4 text-xs text-muted-text uppercase tracking-wider">Directory map</h3>
        <div className="space-y-2">
          {claudeDirectoryItems.map((item) => (
            <div
              key={item.path}
              className="flex items-center justify-between gap-4 rounded-lg border border-[var(--glass-border)] px-3 py-2"
            >
              <div className="flex min-w-0 items-center gap-2">
                <Folder className="h-3.5 w-3.5 shrink-0 text-muted-text" />
                <span className="truncate font-mono text-xs text-neutral-ink">{item.path}</span>
              </div>
              <span className="max-w-[330px] truncate text-xs text-muted-text">{item.purpose}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

export function AgentToolsPage(): ReactElement {
  const [activeTool, setActiveTool] = useState<AgentTool>('codex')

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div className="inline-flex items-center rounded-lg border border-[var(--color-input-border)] bg-[var(--color-input-bg)] p-0.5">
          {[
            { id: 'codex' as const, label: 'Codex', icon: Code2 },
            { id: 'claude' as const, label: 'Claude Code', icon: Bot }
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setActiveTool(id)}
              className={cn(
                'flex items-center gap-2 rounded-md px-3 py-1.5 text-sm transition-colors',
                activeTool === id
                  ? 'bg-surface-overlay text-neutral-ink font-medium'
                  : 'text-muted-text hover:text-neutral-ink'
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-[var(--glass-border)] px-2.5 py-1.5 text-xs text-muted-text">
          <Check className="h-3.5 w-3.5" />
          Official file structure mapped
        </div>
      </div>

      {activeTool === 'codex' ? <CodexPanel /> : <ClaudePanel />}
    </div>
  )
}

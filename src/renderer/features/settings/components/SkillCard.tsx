import type { ReactElement } from 'react'
import { useEffect, useState } from 'react'
import { Check, ChevronDown, Code2, Copy, FolderOpen, Loader2, Trash2 } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { Button } from '@renderer/shared/components'
import type {
  AgentSkillAgentId,
  AgentSkillAgentInfo,
  AgentSkillInstallState,
  AgentSkillTargetId,
  BundledAgentSkillInfo
} from '@shared/types'
import type { AgentSkillAgentState } from '@shared/agentSkills'

export function CopyButton({
  label,
  iconOnly = false,
  quiet = false,
  ariaLabel,
  onCopy
}: {
  label?: string
  iconOnly?: boolean
  /** A borderless button for secondary copies, so it never competes with the main action. */
  quiet?: boolean
  ariaLabel?: string
  /** Resolves true when the text reached the clipboard. */
  onCopy: () => Promise<boolean>
}): ReactElement {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])

  const handleClick = async (): Promise<void> => {
    if (await onCopy()) setCopied(true)
  }

  if (iconOnly) {
    return (
      <button
        type="button"
        className="focus-ring-red flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-text transition-colors hover:bg-[var(--color-overlay-bg)] hover:text-neutral-ink"
        aria-label={copied ? 'Copied' : ariaLabel}
        data-tooltip={copied ? 'Copied' : ariaLabel}
        onClick={() => void handleClick()}
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    )
  }

  return (
    <Button
      variant={quiet ? 'ghost' : 'outline'}
      size="sm"
      className={cn(
        'h-8 shrink-0',
        quiet
          ? 'text-muted-text hover:bg-[var(--color-overlay-bg)] hover:text-neutral-ink'
          : 'border-[var(--color-border-subtle)] bg-transparent hover:bg-[var(--color-overlay-bg)]'
      )}
      onClick={() => void handleClick()}
    >
      {copied ? <Check /> : <Copy />}
      {copied ? 'Copied' : label}
    </Button>
  )
}

function Checkbox({
  checked,
  disabled,
  label,
  onChange
}: {
  checked: boolean
  disabled?: boolean
  label: string
  onChange: () => void
}): ReactElement {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={cn(
        'focus-ring-red flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        checked
          ? 'border-maek-red bg-maek-red text-white'
          : 'border-[var(--color-input-border)] bg-transparent'
      )}
    >
      {checked && <Check className="h-3 w-3" strokeWidth={3} />}
    </button>
  )
}

function describeState(state: AgentSkillAgentState, detected: boolean): string {
  const labels: Record<AgentSkillInstallState, string> = {
    'not-installed': detected ? 'Not installed' : 'Not detected',
    current: state.installedVersion ? `Installed · v${state.installedVersion}` : 'Installed',
    outdated: 'Update available',
    modified: 'Edited by you',
    unmanaged: 'Existing copy'
  }
  return labels[state.state]
}

export interface SkillCardProps {
  skill: BundledAgentSkillInfo
  agents: AgentSkillAgentInfo[]
  states: Record<AgentSkillAgentId, AgentSkillAgentState>
  selected: AgentSkillAgentId[]
  /** Folders the selected tools will be installed into, for display. */
  plannedFolders: string[]
  busy: boolean
  /** Cards start folded when a page lists many skills. */
  defaultOpen: boolean
  onToggleAgent: (agentId: AgentSkillAgentId) => void
  onInstall: () => void
  onCopyStarter: (text: string) => Promise<boolean>
  onViewSource: () => void
  onRemove: (agentId: AgentSkillAgentId, folder: AgentSkillTargetId) => void
  onReveal: (folder: AgentSkillTargetId) => void
}

/** One line for the folded header: where the skill is installed. */
function summarizeInstall(
  agents: AgentSkillAgentInfo[],
  states: Record<AgentSkillAgentId, AgentSkillAgentState>
): { text: string; attention: boolean } {
  const installed = agents.filter((agent) => states[agent.id].state !== 'not-installed')
  if (installed.length === 0) return { text: 'Not installed', attention: false }
  if (installed.some((agent) => states[agent.id].state === 'outdated')) {
    return { text: 'Update available', attention: true }
  }
  return {
    text: `Installed · ${installed.length} ${installed.length === 1 ? 'agent' : 'agents'}`,
    attention: false
  }
}

function SectionLabel({ children }: { children: string }): ReactElement {
  return <h4 className="mb-1.5 text-xs uppercase tracking-wider text-muted-text">{children}</h4>
}

export function SkillCard({
  skill,
  agents,
  states,
  selected,
  plannedFolders,
  busy,
  defaultOpen,
  onToggleAgent,
  onInstall,
  onCopyStarter,
  onViewSource,
  onRemove,
  onReveal
}: SkillCardProps): ReactElement {
  const [open, setOpen] = useState(defaultOpen)
  const updating =
    selected.length > 0 && selected.every((agentId) => states[agentId].state === 'outdated')
  const verb = updating ? 'Update' : 'Install'
  const countLabel = `${selected.length} ${selected.length === 1 ? 'agent' : 'agents'}`
  const summary = summarizeInstall(agents, states)
  const asks =
    skill.commands.length > 0
      ? skill.commands.map((command) => ({
          key: command.name,
          phrase: command.requestStarter,
          note: command.description,
          copyLabel: `Copy request for ${command.name}`
        }))
      : [
          {
            key: 'request',
            phrase: skill.requestStarter,
            note: skill.requestHint
              ? `For example: ${skill.requestHint}`
              : 'Then describe what you want.',
            copyLabel: 'Copy request'
          }
        ]

  return (
    <article className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-input-bg)]">
      {/* Header: identity, install summary, fold, source */}
      <div className="flex items-start gap-2 p-4">
        <button
          type="button"
          className="focus-ring-red -m-1 flex min-w-0 flex-1 items-start gap-2 rounded-lg p-1 text-left"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <ChevronDown
            className={cn(
              'mt-0.5 h-4 w-4 shrink-0 text-muted-text transition-transform',
              !open && '-rotate-90'
            )}
          />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span className="truncate text-sm font-medium text-neutral-ink">
                {skill.displayName}
              </span>
              <span className="shrink-0 rounded-full border border-[var(--color-border-subtle)] px-1.5 py-px text-[11px] text-muted-text">
                v{skill.skillVersion}
              </span>
              <span
                className={cn(
                  'shrink-0 text-xs',
                  summary.attention ? 'text-maek-red' : 'text-muted-text'
                )}
              >
                {summary.text}
              </span>
            </span>
            <span className="mt-0.5 block truncate font-mono text-xs text-muted-text">
              {skill.id}
            </span>
          </span>
        </button>
        <button
          type="button"
          className="focus-ring-red flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-text transition-colors hover:bg-[var(--color-overlay-bg)] hover:text-neutral-ink"
          aria-label="View source"
          onClick={onViewSource}
        >
          <Code2 className="h-4 w-4" />
        </button>
      </div>

      {open && (
        <>
          <p className="px-4 pb-3 text-xs leading-relaxed text-muted-text">{skill.description}</p>

          {/* 1. Coding agents: install the skill folder */}
          <section className="border-t border-[var(--color-border-subtle)] px-4 py-3">
            <SectionLabel>In a coding agent</SectionLabel>
            <ul className="grid grid-cols-2 gap-x-3">
              {agents.map((agent) => {
                const state = states[agent.id]
                const isCurrent = state.state === 'current'
                const isSelected = selected.includes(agent.id)
                const removable =
                  state.folder !== null &&
                  state.state !== 'unmanaged' &&
                  state.state !== 'not-installed'
                return (
                  <li
                    key={agent.id}
                    className="group flex items-center gap-2.5 rounded-lg px-2 py-1 hover:bg-[var(--color-overlay-bg)]"
                  >
                    {isCurrent ? (
                      <Check className="h-4 w-4 shrink-0 text-muted-text" aria-hidden />
                    ) : (
                      <Checkbox
                        checked={isSelected}
                        label={`Install for ${agent.label}`}
                        onChange={() => onToggleAgent(agent.id)}
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm leading-tight text-neutral-ink">
                        {agent.label}
                      </p>
                      <p
                        className={cn(
                          'truncate text-[11px] leading-tight',
                          state.state === 'outdated' ? 'text-maek-red' : 'text-muted-text'
                        )}
                      >
                        {describeState(state, agent.detected)}
                      </p>
                    </div>
                    {state.folder && (
                      <div className="flex shrink-0 items-center opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                        <button
                          type="button"
                          className="focus-ring-red flex h-6 w-6 items-center justify-center rounded-full text-muted-text transition-colors hover:bg-[var(--color-overlay-bg)] hover:text-neutral-ink"
                          aria-label={`Show ${agent.label} copy in Finder`}
                          onClick={() => onReveal(state.folder as AgentSkillTargetId)}
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                        </button>
                        {removable && (
                          <button
                            type="button"
                            className="focus-ring-red flex h-6 w-6 items-center justify-center rounded-full text-muted-text transition-colors hover:bg-[var(--color-overlay-bg)] hover:text-neutral-ink"
                            aria-label={`Remove from ${agent.label}`}
                            onClick={() => onRemove(agent.id, state.folder as AgentSkillTargetId)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>

            <div className="mt-2 flex items-center gap-3">
              <p className="min-w-0 flex-1 truncate text-xs text-muted-text">
                {plannedFolders.length > 0
                  ? `Installs to ${plannedFolders.join(', ')}`
                  : 'Choose the agents you use'}
              </p>
              <Button
                size="sm"
                className="h-8 shrink-0"
                disabled={busy || selected.length === 0}
                onClick={onInstall}
              >
                {busy && <Loader2 className="animate-spin" />}
                {selected.length > 0 ? `${verb} for ${countLabel}` : verb}
              </Button>
            </div>
          </section>

          {/* 2. How to start a request. Every row shows the exact phrase that is copied, with a
              note under it. The phrase names the skill, so pasting it activates the skill, and
              it ends where the user's own words begin. A skill with subcommands has one row
              per command; any other skill has one row. */}
          <section className="border-t border-[var(--color-border-subtle)] px-4 py-3">
            <SectionLabel>Then ask</SectionLabel>
            <ul className="-mx-2 space-y-0.5">
              {asks.map((ask) => (
                <li
                  key={ask.key}
                  className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-[var(--color-overlay-bg)]"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm leading-snug text-neutral-ink">{ask.phrase}</p>
                    <p className="text-xs leading-relaxed text-muted-text">{ask.note}</p>
                  </div>
                  <CopyButton
                    iconOnly
                    ariaLabel={ask.copyLabel}
                    onCopy={() => onCopyStarter(`${ask.phrase} `)}
                  />
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs leading-relaxed text-muted-text">
              Paste it into your agent, then write what you want after the colon.
            </p>
          </section>
        </>
      )}
    </article>
  )
}

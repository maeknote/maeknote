import type { ReactElement } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { ConfirmDialog, useToast } from '@renderer/shared/components'
import { getAgentSkillState, planInstallFolders } from '@shared/agentSkills'
import type { AgentSkillAgentState } from '@shared/agentSkills'
import type {
  AgentSkillAgentId,
  AgentSkillsStatus,
  AgentSkillTargetId,
  BundledAgentSkillInfo
} from '@shared/types'
import { SkillCard } from './SkillCard'
import { SkillSourceDialog } from './SkillSourceDialog'

type PendingConfirm =
  | { kind: 'replace'; skill: BundledAgentSkillInfo; agentIds: AgentSkillAgentId[] }
  | {
      kind: 'remove'
      skill: BundledAgentSkillInfo
      folder: AgentSkillTargetId
      agentLabel: string
    }

type Selection = Record<string, AgentSkillAgentId[]>

function statesFor(
  status: AgentSkillsStatus,
  skillId: string
): Record<AgentSkillAgentId, AgentSkillAgentState> {
  const states = {} as Record<AgentSkillAgentId, AgentSkillAgentState>
  for (const agent of status.agents) {
    states[agent.id] = getAgentSkillState(agent.reads, skillId, status.targets)
  }
  return states
}

/** Detected tools that still need this skill start checked. */
function defaultSelection(
  status: AgentSkillsStatus,
  states: Record<AgentSkillAgentId, AgentSkillAgentState>
): AgentSkillAgentId[] {
  return status.agents
    .filter(
      (agent) =>
        agent.detected &&
        (states[agent.id].state === 'not-installed' || states[agent.id].state === 'outdated')
    )
    .map((agent) => agent.id)
}

export function SkillsPage(): ReactElement {
  const { showToast } = useToast()
  const [status, setStatus] = useState<AgentSkillsStatus | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selection, setSelection] = useState<Selection>({})
  const [busySkillId, setBusySkillId] = useState<string | null>(null)
  const [pending, setPending] = useState<PendingConfirm | null>(null)
  const [sourceSkill, setSourceSkill] = useState<BundledAgentSkillInfo | null>(null)

  const refresh = useCallback(async (): Promise<void> => {
    const result = await window.api.getAgentSkillsStatus()
    if (!result.success) {
      setLoadError(result.error)
      return
    }
    setLoadError(null)
    setStatus(result.status)
    // Seed new skills; drop tools that became current since the last look.
    setSelection((previous) => {
      const next: Selection = {}
      for (const skill of result.status.bundled) {
        const states = statesFor(result.status, skill.id)
        next[skill.id] = previous[skill.id]
          ? previous[skill.id].filter((agentId) => states[agentId]?.state !== 'current')
          : defaultSelection(result.status, states)
      }
      return next
    })
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const statesBySkill = useMemo(() => {
    const map: Record<string, Record<AgentSkillAgentId, AgentSkillAgentState>> = {}
    if (status) for (const skill of status.bundled) map[skill.id] = statesFor(status, skill.id)
    return map
  }, [status])

  const copyText = useCallback(
    async (text: string, message: string): Promise<boolean> => {
      try {
        await navigator.clipboard.writeText(text)
        showToast(message, 'success')
        return true
      } catch {
        showToast('Could not copy to the clipboard', 'error')
        return false
      }
    },
    [showToast]
  )

  const copyInstructions = useCallback(
    async (skillId: string): Promise<boolean> => {
      const result = await window.api.getAgentSkillPrompt(skillId)
      if (!result.success) {
        showToast(result.error, 'error')
        return false
      }
      return copyText(result.prompt, 'Instructions copied. Paste them at the start of a chat.')
    },
    [copyText, showToast]
  )

  const install = useCallback(
    async (
      skill: BundledAgentSkillInfo,
      agentIds: AgentSkillAgentId[],
      replace = false
    ): Promise<void> => {
      setBusySkillId(skill.id)
      try {
        const result = await window.api.installAgentSkill({
          skillId: skill.id,
          agentIds,
          replaceModified: replace
        })
        if (!result.success) {
          showToast(result.error, 'error')
          return
        }
        if (result.items.some((item) => item.outcome === 'needs-confirmation')) {
          setPending({ kind: 'replace', skill, agentIds })
        }
        const failed = result.items.find((item) => item.outcome === 'failed')
        if (failed) {
          showToast(
            `Could not install ${skill.displayName}: ${failed.error ?? 'unknown error'}`,
            'error'
          )
        } else {
          // Name only the tools whose folder was written in this call. A folder still waiting
          // for the replace confirmation must not be reported as done.
          const written = result.items
            .filter((item) => item.outcome === 'installed' || item.outcome === 'updated')
            .map((item) => item.target)
          const labels = (status?.agents ?? [])
            .filter(
              (agent) =>
                agentIds.includes(agent.id) &&
                agent.reads.some((folder) => written.includes(folder))
            )
            .map((agent) => agent.label)
          if (labels.length > 0) {
            showToast(`${skill.displayName} installed for ${labels.join(', ')}`, 'success')
          }
        }
      } finally {
        setBusySkillId(null)
        await refresh()
      }
    },
    [refresh, showToast, status]
  )

  const remove = useCallback(
    async (skill: BundledAgentSkillInfo, folder: AgentSkillTargetId): Promise<void> => {
      setBusySkillId(skill.id)
      try {
        const result = await window.api.uninstallAgentSkill({ target: folder, skillId: skill.id })
        if (result.success) showToast(`${skill.displayName} removed`, 'success')
        else showToast(result.error, 'error')
      } finally {
        setBusySkillId(null)
        await refresh()
      }
    },
    [refresh, showToast]
  )

  const confirmPending = (): void => {
    const current = pending
    setPending(null)
    if (!current) return
    if (current.kind === 'replace') void install(current.skill, current.agentIds, true)
    else void remove(current.skill, current.folder)
  }

  const folderPath = (folder: AgentSkillTargetId): string =>
    status?.targets.find((target) => target.id === folder)?.displayPath ?? folder

  const removeDescription = (): string => {
    if (pending?.kind !== 'remove') return ''
    const target = status?.targets.find((candidate) => candidate.id === pending.folder)
    const shared = target ? ` ${target.usedBy.join(', ')} read this folder.` : ''
    return `${pending.skill.displayName} will be removed from ${folderPath(pending.folder)}.${shared} If you edited it, a backup is kept in the app data folder.`
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-text">
        Skills teach your AI agent how to work with Maek Note.
      </p>

      {loadError && <p className="text-xs text-[var(--color-destructive)]">{loadError}</p>}
      {!status && !loadError && (
        <p className="flex items-center gap-2 text-xs text-muted-text">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
        </p>
      )}
      {status && status.bundled.length === 0 && (
        <p className="text-xs text-muted-text">This version of Maek Note ships no skills.</p>
      )}

      {status?.duplicateWarning && (
        <p className="text-xs leading-relaxed text-muted-text">{status.duplicateWarning}</p>
      )}

      {status?.bundled.map((skill) => {
        const selected = selection[skill.id] ?? []
        return (
          <SkillCard
            key={skill.id}
            skill={skill}
            agents={status.agents}
            states={statesBySkill[skill.id]}
            selected={selected}
            plannedFolders={planInstallFolders(selected).map(folderPath)}
            busy={busySkillId === skill.id}
            onToggleAgent={(agentId) =>
              setSelection((previous) => {
                const current = previous[skill.id] ?? []
                return {
                  ...previous,
                  [skill.id]: current.includes(agentId)
                    ? current.filter((id) => id !== agentId)
                    : [...current, agentId]
                }
              })
            }
            onInstall={() => void install(skill, selected)}
            defaultOpen={status.bundled.length <= 2}
            onCopyInstructions={() => copyInstructions(skill.id)}
            onCopyStarter={(text) =>
              copyText(text, 'Copied. Paste it into your agent and add what you want.')
            }
            onViewSource={() => setSourceSkill(skill)}
            onRemove={(agentId, folder) =>
              setPending({
                kind: 'remove',
                skill,
                folder,
                agentLabel: status.agents.find((agent) => agent.id === agentId)?.label ?? ''
              })
            }
            onReveal={(folder) =>
              void window.api
                .revealAgentSkill({ target: folder, skillId: skill.id })
                .then((result) => {
                  if (!result.success) showToast(result.error, 'error')
                })
            }
          />
        )
      })}

      <SkillSourceDialog
        skill={sourceSkill}
        onClose={() => setSourceSkill(null)}
        onCopy={(text) => copyText(text, 'Copied')}
      />

      <ConfirmDialog
        open={pending !== null}
        title={pending?.kind === 'remove' ? 'Remove skill?' : 'Replace existing skill?'}
        description={
          pending?.kind === 'remove'
            ? removeDescription()
            : pending
              ? `${pending.skill.displayName} already exists in a folder you chose, and it was edited or not installed by Maek Note. Replacing it keeps a backup in the app data folder (agent-skill-backups).`
              : ''
        }
        confirmLabel={pending?.kind === 'remove' ? 'Remove' : 'Replace'}
        onCancel={() => setPending(null)}
        onConfirm={confirmPending}
      />
    </div>
  )
}

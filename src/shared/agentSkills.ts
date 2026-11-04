// Pure helpers shared by the main process (install planning) and the renderer
// (what to show per tool). No I/O here.

import type {
  AgentSkillAgentId,
  AgentSkillInstallState,
  AgentSkillTargetId,
  AgentSkillTargetStatus
} from './types'

export interface AgentDefinition {
  id: AgentSkillAgentId
  label: string
  /**
   * Install folders this tool reads, best first. Cursor and GitHub Copilot read
   * both shared folders; the neutral `~/.agents/skills` is preferred.
   * Paths come from each tool's official docs; re-check when a tool changes.
   */
  reads: AgentSkillTargetId[]
}

/** Order matters: tools with a single folder come first so Cursor and Copilot can reuse it. */
export const AGENT_DEFINITIONS: AgentDefinition[] = [
  { id: 'claude-code', label: 'Claude Code', reads: ['claude'] },
  { id: 'codex', label: 'Codex', reads: ['agents'] },
  { id: 'cursor', label: 'Cursor', reads: ['agents', 'claude'] },
  { id: 'copilot', label: 'GitHub Copilot', reads: ['agents', 'claude'] },
  { id: 'antigravity', label: 'Antigravity', reads: ['antigravity'] },
  { id: 'opencode', label: 'OpenCode', reads: ['opencode'] }
]

export function getAgentDefinition(id: AgentSkillAgentId): AgentDefinition {
  const agent = AGENT_DEFINITIONS.find((candidate) => candidate.id === id)
  if (!agent) throw new Error(`Unknown agent: ${id}`)
  return agent
}

/**
 * The fewest folders that cover the selected tools. A tool whose folder is
 * already in the set reuses it, so the same skill is never written to two
 * folders that one tool reads.
 */
export function planInstallFolders(agentIds: AgentSkillAgentId[]): AgentSkillTargetId[] {
  const selected = new Set(agentIds)
  const folders: AgentSkillTargetId[] = []
  for (const agent of AGENT_DEFINITIONS) {
    if (!selected.has(agent.id)) continue
    if (agent.reads.some((folder) => folders.includes(folder))) continue
    folders.push(agent.reads[0])
  }
  return folders
}

export interface AgentSkillAgentState {
  state: AgentSkillInstallState
  installedVersion: string | null
  /** The folder this tool reads the skill from; null when not installed. */
  folder: AgentSkillTargetId | null
}

/** What one tool sees for one skill, from the per-folder install states. */
export function getAgentSkillState(
  reads: AgentSkillTargetId[],
  skillId: string,
  targets: AgentSkillTargetStatus[]
): AgentSkillAgentState {
  const found = reads.flatMap((folder) => {
    const entry = targets
      .find((target) => target.id === folder)
      ?.skills.find((skill) => skill.skillId === skillId)
    return entry && entry.state !== 'not-installed' ? [{ folder, entry }] : []
  })
  if (found.length === 0) return { state: 'not-installed', installedVersion: null, folder: null }
  // A copy Maek Note manages beats a foreign one.
  const best = found.find(({ entry }) => entry.state !== 'unmanaged') ?? found[0]
  return {
    state: best.entry.state,
    installedVersion: best.entry.installedVersion,
    folder: best.folder
  }
}

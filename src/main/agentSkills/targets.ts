import type { AgentSkillAgentId, AgentSkillTargetId } from '../../shared/types'
import { AGENT_DEFINITIONS } from '../../shared/agentSkills'

export interface AgentSkillTargetDefinition {
  id: AgentSkillTargetId
  label: string
  /** Skills folder below the home directory. */
  skillsDir: string[]
}

/**
 * The folders the installer writes to. Which tools read each folder is defined
 * once, in shared/agentSkills.ts. Paths come from each tool's official docs;
 * re-check when a tool changes.
 */
export const AGENT_SKILL_TARGETS: AgentSkillTargetDefinition[] = [
  { id: 'claude', label: 'Claude Code folder', skillsDir: ['.claude', 'skills'] },
  { id: 'agents', label: 'Shared agents folder', skillsDir: ['.agents', 'skills'] },
  { id: 'antigravity', label: 'Antigravity folder', skillsDir: ['.gemini', 'config', 'skills'] },
  { id: 'opencode', label: 'OpenCode folder', skillsDir: ['.config', 'opencode', 'skills'] }
]

/** Folders below home whose existence means the tool is probably installed. */
export const AGENT_DETECT_PATHS: Record<AgentSkillAgentId, string[][]> = {
  'claude-code': [['.claude']],
  codex: [['.codex']],
  cursor: [['.cursor']],
  copilot: [['.copilot']],
  antigravity: [['.gemini']],
  opencode: [['.config', 'opencode']]
}

export function getTargetDefinition(id: AgentSkillTargetId): AgentSkillTargetDefinition {
  const target = AGENT_SKILL_TARGETS.find((candidate) => candidate.id === id)
  if (!target) throw new Error(`Unknown agent skill target: ${id}`)
  return target
}

/** Tool names that read a folder, for display. */
export function toolsReading(id: AgentSkillTargetId): string[] {
  return AGENT_DEFINITIONS.filter((agent) => agent.reads.includes(id)).map((agent) => agent.label)
}

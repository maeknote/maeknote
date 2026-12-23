// The bundled agent skills and where they are installed.

/** Folders the installer writes to. Several tools can read the same folder. */
export type AgentSkillTargetId = 'claude' | 'agents' | 'antigravity' | 'opencode'

/** Tools the user picks when installing a skill. */
export type AgentSkillAgentId =
  | 'claude-code'
  | 'codex'
  | 'cursor'
  | 'copilot'
  | 'antigravity'
  | 'opencode'

export type AgentSkillInstallState =
  | 'not-installed'
  | 'current'
  | 'outdated'
  | 'modified'
  | 'unmanaged'

/** One subcommand of a skill, such as `edit` for `maek-database`. */
export interface AgentSkillCommand {
  /** Lowercase word that follows the skill name. */
  name: string
  /** One line for the card. */
  description: string
  /** The start of a request that picks this command; the user finishes it with their own words. */
  requestStarter: string
}

export interface BundledAgentSkillInfo {
  id: string
  displayName: string
  description: string
  /** The start of a request the user pastes into an agent and finishes with their own words. */
  requestStarter: string
  /** An example of how to finish it. */
  requestHint: string | null
  /** Subcommands, in the order the skill declares them. Empty when the skill has none. */
  commands: AgentSkillCommand[]
  skillVersion: string
  /** Page API version the skill targets; null when the skill does not use the page API. */
  apiVersion: string | null
}

export interface AgentSkillInstallEntry {
  skillId: string
  state: AgentSkillInstallState
  installedVersion: string | null
  bundledVersion: string
}

export interface AgentSkillTargetStatus {
  id: AgentSkillTargetId
  label: string
  /** Tools that read this folder. */
  usedBy: string[]
  /** Folder shown to the user, for example `~/.claude/skills`. */
  displayPath: string
  /** True when one of the tools that use this folder looks installed. */
  detected: boolean
  skills: AgentSkillInstallEntry[]
}

export interface AgentSkillAgentInfo {
  id: AgentSkillAgentId
  label: string
  /** True when the tool looks installed on this machine. */
  detected: boolean
  /** Install folders this tool reads, best first. */
  reads: AgentSkillTargetId[]
}

export interface AgentSkillsStatus {
  bundled: BundledAgentSkillInfo[]
  agents: AgentSkillAgentInfo[]
  targets: AgentSkillTargetStatus[]
  /** Set when the same skill is installed in two folders one tool reads. */
  duplicateWarning: string | null
}

export type GetAgentSkillsStatusResult =
  | { success: true; status: AgentSkillsStatus }
  | { success: false; error: string }

export interface InstallAgentSkillRequest {
  skillId: string
  /** The tools to install for. Main picks the fewest folders that cover them. */
  agentIds: AgentSkillAgentId[]
  /** Confirm replacing a modified or unmanaged folder (a backup is made first). */
  replaceModified?: boolean
}

export type AgentSkillInstallOutcome =
  | 'installed'
  | 'updated'
  | 'unchanged'
  | 'needs-confirmation'
  | 'failed'

export interface AgentSkillInstallItemResult {
  skillId: string
  target: AgentSkillTargetId
  outcome: AgentSkillInstallOutcome
  /** State before this call. */
  previousState: AgentSkillInstallState
  backupPath?: string
  error?: string
}

export type InstallAgentSkillResult =
  | { success: true; items: AgentSkillInstallItemResult[] }
  | { success: false; error: string }

export interface UninstallAgentSkillRequest {
  target: AgentSkillTargetId
  skillId: string
}

export type UninstallAgentSkillResult =
  | { success: true; backupPath?: string }
  | { success: false; error: string }

export type GetAgentSkillPromptResult =
  | { success: true; prompt: string }
  | { success: false; error: string }

export interface AgentSkillSourceFile {
  /** Path inside the skill folder, forward slashes. */
  path: string
  content: string
  /** True when the file was cut to keep the view small. */
  truncated: boolean
}

export type GetAgentSkillSourceResult =
  | { success: true; files: AgentSkillSourceFile[] }
  | { success: false; error: string }

export interface RevealAgentSkillRequest {
  target: AgentSkillTargetId
  skillId: string
}

export type RevealAgentSkillResult = { success: true } | { success: false; error: string }

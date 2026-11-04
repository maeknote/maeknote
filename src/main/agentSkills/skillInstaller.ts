import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { cp, lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type {
  AgentSkillAgentId,
  AgentSkillAgentInfo,
  AgentSkillInstallEntry,
  AgentSkillInstallItemResult,
  AgentSkillInstallState,
  AgentSkillsStatus,
  AgentSkillTargetId,
  AgentSkillTargetStatus,
  AgentSkillSourceFile,
  InstallAgentSkillRequest
} from '../../shared/types'
import { AGENT_DEFINITIONS, planInstallFolders } from '../../shared/agentSkills'
import { hashDirectory, MANAGED_MARKER, splitSkillFile, type BundledSkill } from './bundle'
import {
  AGENT_DETECT_PATHS,
  AGENT_SKILL_TARGETS,
  getTargetDefinition,
  toolsReading
} from './targets'

export interface InstallerContext {
  homeDir: string
  bundled: BundledSkill[]
  /** Where replaced or removed installs are backed up (outside any skills folder). */
  backupRoot: string
  now?: () => Date
}

interface ManagedMarker {
  skillId: string
  skillVersion: string
  apiVersion: string | null
  files: Record<string, string>
}

interface InstalledState {
  state: AgentSkillInstallState
  installedVersion: string | null
  isSymlink: boolean
}

function skillsDirFor(ctx: InstallerContext, target: AgentSkillTargetId): string {
  return join(ctx.homeDir, ...getTargetDefinition(target).skillsDir)
}

export function installedSkillPath(
  ctx: InstallerContext,
  target: AgentSkillTargetId,
  skillId: string
): string {
  return join(skillsDirFor(ctx, target), skillId)
}

function sameFiles(a: Record<string, string>, b: Record<string, string>): boolean {
  const keysA = Object.keys(a)
  if (keysA.length !== Object.keys(b).length) return false
  return keysA.every((key) => a[key] === b[key])
}

async function readMarker(dir: string): Promise<ManagedMarker | null> {
  try {
    const parsed = JSON.parse(await readFile(join(dir, MANAGED_MARKER), 'utf8')) as ManagedMarker
    if (!parsed || typeof parsed !== 'object' || typeof parsed.files !== 'object') return null
    return parsed
  } catch {
    return null
  }
}

async function readInstalledState(dir: string, bundled: BundledSkill): Promise<InstalledState> {
  let stats
  try {
    stats = await lstat(dir)
  } catch {
    return { state: 'not-installed', installedVersion: null, isSymlink: false }
  }
  // A symlink is a developer link (npm run skills:link); never treat it as ours.
  if (stats.isSymbolicLink() || !stats.isDirectory()) {
    return { state: 'unmanaged', installedVersion: null, isSymlink: stats.isSymbolicLink() }
  }

  const marker = await readMarker(dir)
  if (!marker) return { state: 'unmanaged', installedVersion: null, isSymlink: false }

  const onDisk = await hashDirectory(dir)
  if (!sameFiles(onDisk, marker.files)) {
    return { state: 'modified', installedVersion: marker.skillVersion, isSymlink: false }
  }
  const upToDate = sameFiles(marker.files, bundled.files)
  return {
    state: upToDate ? 'current' : 'outdated',
    installedVersion: marker.skillVersion,
    isSymlink: false
  }
}

function isAgentDetected(ctx: InstallerContext, agentId: AgentSkillAgentId): boolean {
  return AGENT_DETECT_PATHS[agentId].some((parts) => existsSync(join(ctx.homeDir, ...parts)))
}

export async function getStatus(ctx: InstallerContext): Promise<AgentSkillsStatus> {
  const targets: AgentSkillTargetStatus[] = []

  for (const definition of AGENT_SKILL_TARGETS) {
    const skills: AgentSkillInstallEntry[] = []
    for (const bundled of ctx.bundled) {
      const installed = await readInstalledState(
        installedSkillPath(ctx, definition.id, bundled.id),
        bundled
      )
      skills.push({
        skillId: bundled.id,
        state: installed.state,
        installedVersion: installed.installedVersion,
        bundledVersion: bundled.skillVersion
      })
    }
    targets.push({
      id: definition.id,
      label: definition.label,
      usedBy: toolsReading(definition.id),
      displayPath: `~/${definition.skillsDir.join('/')}`,
      detected: AGENT_DEFINITIONS.some(
        (agent) => agent.reads.includes(definition.id) && isAgentDetected(ctx, agent.id)
      ),
      skills
    })
  }

  const agents: AgentSkillAgentInfo[] = AGENT_DEFINITIONS.map((agent) => ({
    id: agent.id,
    label: agent.label,
    detected: isAgentDetected(ctx, agent.id),
    reads: agent.reads
  }))

  return {
    bundled: ctx.bundled.map((skill) => ({
      id: skill.id,
      displayName: skill.displayName,
      description: skill.description,
      requestStarter: skill.requestStarter,
      requestHint: skill.requestHint,
      commands: skill.commands,
      skillVersion: skill.skillVersion,
      apiVersion: skill.apiVersion
    })),
    agents,
    targets,
    duplicateWarning: findDuplicateWarning(ctx, targets)
  }
}

/** Cursor and Copilot read both shared folders; the same skill in both loads twice. */
function findDuplicateWarning(
  ctx: InstallerContext,
  targets: AgentSkillTargetStatus[]
): string | null {
  const claude = targets.find((target) => target.id === 'claude')
  const agents = targets.find((target) => target.id === 'agents')
  if (!claude || !agents) return null
  const readsBoth = (['cursor', 'copilot'] as const).some((agentId) =>
    isAgentDetected(ctx, agentId)
  )
  if (!readsBoth) return null

  const installedIn = (target: AgentSkillTargetStatus, skillId: string): boolean =>
    target.skills.some((entry) => entry.skillId === skillId && entry.state !== 'not-installed')
  const doubled = ctx.bundled.filter(
    (skill) => installedIn(claude, skill.id) && installedIn(agents, skill.id)
  )
  if (doubled.length === 0) return null
  // Claude Code only reads one folder and Codex only the other, so installing for both
  // makes this unavoidable. It is a note, not an instruction.
  return `Cursor and GitHub Copilot read both ${claude.displayPath} and ${agents.displayPath}, so they may list ${doubled
    .map((skill) => skill.id)
    .join(', ')} twice. The copies are identical.`
}

function timestampFolder(ctx: InstallerContext): string {
  return (ctx.now?.() ?? new Date()).toISOString().replace(/[:.]/g, '-')
}

async function backupInstall(
  ctx: InstallerContext,
  target: AgentSkillTargetId,
  skillId: string,
  source: string,
  isSymlink: boolean
): Promise<string | undefined> {
  // A link only points at files that live elsewhere; removing it loses nothing.
  if (isSymlink) return undefined
  const destination = join(ctx.backupRoot, target, timestampFolder(ctx), skillId)
  await mkdir(dirname(destination), { recursive: true })
  await cp(source, destination, { recursive: true })
  return destination
}

async function copyBundledFiles(bundled: BundledSkill, destination: string): Promise<void> {
  for (const relative of Object.keys(bundled.files)) {
    const output = join(destination, ...relative.split('/'))
    await mkdir(dirname(output), { recursive: true })
    await writeFile(output, await readFile(join(bundled.dir, ...relative.split('/'))))
  }
  const marker: ManagedMarker = {
    skillId: bundled.id,
    skillVersion: bundled.skillVersion,
    apiVersion: bundled.apiVersion,
    files: bundled.files
  }
  await writeFile(join(destination, MANAGED_MARKER), JSON.stringify(marker, null, 2) + '\n')
}

/** Installs one skill: copy to a temp folder, then swap it in. */
async function installOne(
  ctx: InstallerContext,
  target: AgentSkillTargetId,
  bundled: BundledSkill,
  replaceModified: boolean
): Promise<AgentSkillInstallItemResult> {
  const skillsDir = skillsDirFor(ctx, target)
  const destination = join(skillsDir, bundled.id)
  const installed = await readInstalledState(destination, bundled)
  const previousState = installed.state

  if (previousState === 'current')
    return { skillId: bundled.id, target, outcome: 'unchanged', previousState }
  if ((previousState === 'modified' || previousState === 'unmanaged') && !replaceModified) {
    return { skillId: bundled.id, target, outcome: 'needs-confirmation', previousState }
  }

  await mkdir(skillsDir, { recursive: true })
  const suffix = randomBytes(4).toString('hex')
  const temp = join(skillsDir, `.${bundled.id}.tmp-${suffix}`)
  const aside = join(skillsDir, `.${bundled.id}.old-${suffix}`)
  let movedAside = false
  let backupPath: string | undefined

  try {
    await copyBundledFiles(bundled, temp)
    if (previousState !== 'not-installed') {
      if (previousState === 'modified' || previousState === 'unmanaged') {
        backupPath = await backupInstall(ctx, target, bundled.id, destination, installed.isSymlink)
      }
      await rename(destination, aside)
      movedAside = true
    }
    await rename(temp, destination)
    if (movedAside) await rm(aside, { recursive: true, force: true })
  } catch (error) {
    await rm(temp, { recursive: true, force: true }).catch(() => undefined)
    if (movedAside && !existsSync(destination)) {
      await rename(aside, destination).catch(() => undefined)
    }
    return {
      skillId: bundled.id,
      target,
      outcome: 'failed',
      previousState,
      backupPath,
      error: error instanceof Error ? error.message : String(error)
    }
  }

  return {
    skillId: bundled.id,
    target,
    outcome: previousState === 'not-installed' ? 'installed' : 'updated',
    previousState,
    backupPath
  }
}

export interface FolderInstallRequest {
  target: AgentSkillTargetId
  /** Default: every bundled skill. */
  skillIds?: string[]
  replaceModified?: boolean
}

/** Installs skills into one folder. */
export async function install(
  ctx: InstallerContext,
  request: FolderInstallRequest
): Promise<AgentSkillInstallItemResult[]> {
  getTargetDefinition(request.target)
  const wanted = request.skillIds ?? ctx.bundled.map((skill) => skill.id)
  const items: AgentSkillInstallItemResult[] = []
  for (const skillId of wanted) {
    const bundled = ctx.bundled.find((skill) => skill.id === skillId)
    if (!bundled) throw new Error(`Unknown skill: ${skillId}`)
    items.push(await installOne(ctx, request.target, bundled, request.replaceModified === true))
  }
  return items
}

/** Installs one skill for the chosen tools, into the fewest folders that cover them. */
export async function installForAgents(
  ctx: InstallerContext,
  request: InstallAgentSkillRequest
): Promise<AgentSkillInstallItemResult[]> {
  if (request.agentIds.length === 0) throw new Error('Choose at least one agent')
  const items: AgentSkillInstallItemResult[] = []
  for (const target of planInstallFolders(request.agentIds)) {
    items.push(
      ...(await install(ctx, {
        target,
        skillIds: [request.skillId],
        replaceModified: request.replaceModified
      }))
    )
  }
  return items
}

/** Removes a managed install. A modified install is backed up first. */
export async function uninstall(
  ctx: InstallerContext,
  target: AgentSkillTargetId,
  skillId: string
): Promise<{ backupPath?: string }> {
  const bundled = ctx.bundled.find((skill) => skill.id === skillId)
  if (!bundled) throw new Error(`Unknown skill: ${skillId}`)
  const destination = installedSkillPath(ctx, target, skillId)
  const installed = await readInstalledState(destination, bundled)

  if (installed.state === 'not-installed') return {}
  if (installed.state === 'unmanaged') {
    throw new Error('This folder was not installed by Maek Note, so it will not be removed.')
  }
  const backupPath =
    installed.state === 'modified'
      ? await backupInstall(ctx, target, skillId, destination, false)
      : undefined
  await rm(destination, { recursive: true, force: true })
  return { backupPath }
}

/** One text block for chat tools that cannot read a skill folder. */
export async function buildPrompt(skill: BundledSkill): Promise<string> {
  const read = (name: string): Promise<string> => readFile(join(skill.dir, name), 'utf8')
  const skillBody = splitSkillFile(await read('SKILL.md')).body.trim()
  const reference = (await read('reference.md').catch(() => '')).trim()
  const typings = (await read('page.d.ts').catch(() => '')).trim()

  const parts = [
    'You are building or editing an HTML tool for Maek Note. Follow the instructions below exactly.',
    skillBody
  ]
  if (reference) parts.push('---\n\n' + reference)
  if (typings) parts.push('---\n\n## page.d.ts\n\n```ts\n' + typings + '\n```')
  return parts.join('\n\n') + '\n'
}

const SOURCE_FILE_LIMIT = 200_000

function sourceRank(path: string): number {
  if (path === 'SKILL.md') return 0
  if (path === 'reference.md') return 1
  if (path === 'page.d.ts') return 2
  return 3
}

/** Original text of every bundled file, for the "View source" dialog. */
export async function readSkillSource(skill: BundledSkill): Promise<AgentSkillSourceFile[]> {
  const paths = Object.keys(skill.files).sort(
    (a, b) => sourceRank(a) - sourceRank(b) || a.localeCompare(b)
  )
  const files: AgentSkillSourceFile[] = []
  for (const path of paths) {
    const content = await readFile(join(skill.dir, ...path.split('/')), 'utf8')
    const truncated = content.length > SOURCE_FILE_LIMIT
    files.push({
      path,
      content: truncated ? content.slice(0, SOURCE_FILE_LIMIT) : content,
      truncated
    })
  }
  return files
}

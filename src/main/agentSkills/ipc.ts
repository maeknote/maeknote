import { app, shell } from 'electron'
import type { IpcRegistrar } from '../security/ipc'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { IPC_CHANNELS } from '../../shared/constants'
import type {
  GetAgentSkillPromptResult,
  GetAgentSkillSourceResult,
  GetAgentSkillsStatusResult,
  InstallAgentSkillRequest,
  InstallAgentSkillResult,
  RevealAgentSkillRequest,
  RevealAgentSkillResult,
  UninstallAgentSkillRequest,
  UninstallAgentSkillResult
} from '../../shared/types'
import { loadBundledSkills } from './bundledSkills'
import {
  buildPrompt,
  getStatus,
  installedSkillPath,
  installForAgents,
  readSkillSource,
  uninstall,
  type InstallerContext
} from './skillInstaller'

async function createContext(): Promise<InstallerContext> {
  return {
    homeDir: app.getPath('home'),
    bundled: await loadBundledSkills(),
    backupRoot: join(app.getPath('userData'), 'agent-skill-backups')
  }
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

/** Writes outside the workspace only happen from these explicit user actions. */
export function registerAgentSkillHandlers(ipcMain: IpcRegistrar): void {
  ipcMain.handle(
    IPC_CHANNELS.AGENT_SKILLS_GET_STATUS,
    async (): Promise<GetAgentSkillsStatusResult> => {
      try {
        return { success: true, status: await getStatus(await createContext()) }
      } catch (err) {
        console.error('[IPC] agent skills status error:', err)
        return { success: false, error: 'Failed to read agent skill status' }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.AGENT_SKILLS_INSTALL,
    async (_event, request: InstallAgentSkillRequest): Promise<InstallAgentSkillResult> => {
      try {
        return { success: true, items: await installForAgents(await createContext(), request) }
      } catch (err) {
        console.error('[IPC] agent skills install error:', err)
        return { success: false, error: messageOf(err, 'Failed to install agent skills') }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.AGENT_SKILLS_UNINSTALL,
    async (_event, request: UninstallAgentSkillRequest): Promise<UninstallAgentSkillResult> => {
      try {
        const result = await uninstall(await createContext(), request.target, request.skillId)
        return { success: true, ...result }
      } catch (err) {
        console.error('[IPC] agent skills uninstall error:', err)
        return { success: false, error: messageOf(err, 'Failed to remove the skill') }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.AGENT_SKILLS_GET_PROMPT,
    async (_event, skillId: string): Promise<GetAgentSkillPromptResult> => {
      try {
        const skill = (await loadBundledSkills()).find((candidate) => candidate.id === skillId)
        if (!skill) return { success: false, error: 'Unknown skill' }
        return { success: true, prompt: await buildPrompt(skill) }
      } catch (err) {
        console.error('[IPC] agent skills prompt error:', err)
        return { success: false, error: 'Failed to build the prompt' }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.AGENT_SKILLS_GET_SOURCE,
    async (_event, skillId: string): Promise<GetAgentSkillSourceResult> => {
      try {
        const skill = (await loadBundledSkills()).find((candidate) => candidate.id === skillId)
        if (!skill) return { success: false, error: 'Unknown skill' }
        return { success: true, files: await readSkillSource(skill) }
      } catch (err) {
        console.error('[IPC] agent skills source error:', err)
        return { success: false, error: 'Failed to read the skill files' }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.AGENT_SKILLS_REVEAL,
    async (_event, request: RevealAgentSkillRequest): Promise<RevealAgentSkillResult> => {
      try {
        const path = installedSkillPath(await createContext(), request.target, request.skillId)
        if (!existsSync(path)) return { success: false, error: 'The skill is not installed' }
        shell.showItemInFolder(path)
        return { success: true }
      } catch (err) {
        console.error('[IPC] agent skills reveal error:', err)
        return { success: false, error: 'Failed to reveal the skill folder' }
      }
    }
  )
}

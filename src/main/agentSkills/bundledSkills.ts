import { app } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { readBundledSkills, type BundledSkill } from './bundle'

const BUNDLE_FOLDER = 'agent-skills'

/** Same lookup order as the onboarding guide, so dev, asar and unpacked builds all work. */
function getBundleCandidates(): string[] {
  return [
    join(process.resourcesPath, BUNDLE_FOLDER),
    join(process.resourcesPath, 'app.asar.unpacked', 'resources', BUNDLE_FOLDER),
    join(app.getAppPath(), 'resources', BUNDLE_FOLDER),
    join(process.cwd(), 'resources', BUNDLE_FOLDER)
  ]
}

export function resolveBundleRoot(): string | null {
  return getBundleCandidates().find((candidate) => existsSync(candidate)) ?? null
}

/** Skills shipped with this app version. Invalid bundles are logged and skipped. */
export async function loadBundledSkills(): Promise<BundledSkill[]> {
  const root = resolveBundleRoot()
  if (!root) return []
  const { skills, invalid } = await readBundledSkills(root)
  for (const item of invalid) {
    console.error(`[AgentSkills] Ignoring bundled skill "${item.id}": ${item.reason}`)
  }
  return skills
}

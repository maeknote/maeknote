import { app } from 'electron'
import { cp, stat } from 'fs/promises'
import { existsSync } from 'fs'
import { join } from 'path'

const GUIDE_FOLDER_NAME = 'Maek Note Guide'

function getGuideSourceCandidates(): string[] {
  return [
    join(
      process.resourcesPath,
      'app.asar.unpacked',
      'resources',
      'onboarding-guide',
      GUIDE_FOLDER_NAME
    ),
    join(app.getAppPath(), 'resources', 'onboarding-guide', GUIDE_FOLDER_NAME),
    join(process.cwd(), 'resources', 'onboarding-guide', GUIDE_FOLDER_NAME)
  ]
}

function resolveGuideSourcePath(): string | null {
  return getGuideSourceCandidates().find((candidate) => existsSync(candidate)) ?? null
}

async function resolveAvailableTargetPath(workspacePath: string): Promise<string> {
  const basePath = join(workspacePath, GUIDE_FOLDER_NAME)
  if (!existsSync(basePath)) return basePath

  for (let i = 2; i <= 20; i++) {
    const candidate = join(workspacePath, `${GUIDE_FOLDER_NAME} ${i}`)
    if (!existsSync(candidate)) return candidate
  }

  return join(workspacePath, `${GUIDE_FOLDER_NAME} ${Date.now()}`)
}

export async function seedOnboardingGuide(workspacePath: string): Promise<void> {
  try {
    const sourcePath = resolveGuideSourcePath()
    if (!sourcePath) {
      console.warn('[OnboardingGuide] Guide source not found; skipping seed')
      return
    }

    const sourceStats = await stat(sourcePath)
    if (!sourceStats.isDirectory()) {
      console.warn('[OnboardingGuide] Guide source is not a directory; skipping seed')
      return
    }

    const targetPath = await resolveAvailableTargetPath(workspacePath)
    await cp(sourcePath, targetPath, { recursive: true, errorOnExist: true })
  } catch (error) {
    console.warn('[OnboardingGuide] Failed to seed guide:', error)
  }
}

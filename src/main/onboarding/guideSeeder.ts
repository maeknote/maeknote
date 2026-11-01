import { app } from 'electron'
import { stat } from 'fs/promises'
import { existsSync } from 'fs'
import { join, relative, sep } from 'path'
import { createDatabaseRecord, getDatabaseByFolderPath, getDatabaseDb } from '../maek/databaseDb'
import { syncDatabaseFromDisk } from '../maek/databaseSync'
import type { DatabaseColumnSchema } from '../../shared/types'
import { copyBundledDirectory } from './copyBundledDirectory'

const GUIDE_FOLDER_NAME = 'Maek Note Guide'
const EXAMPLE_DATABASE_FOLDER_NAME = 'Example Projects'
const EXAMPLE_DATABASE_SCHEMA: DatabaseColumnSchema[] = [
  {
    id: 'status',
    name: 'Status',
    type: 'select',
    order: 0,
    options: ['To Do', 'In Progress', 'Done']
  },
  { id: 'owner', name: 'Owner', type: 'text', order: 1 },
  { id: 'due', name: 'Due', type: 'date', order: 2 },
  {
    id: 'priority',
    name: 'Priority',
    type: 'select',
    order: 3,
    options: ['High', 'Medium', 'Low']
  },
  { id: 'tags', name: 'Tags', type: 'multi-select', order: 4 }
]

function getGuideSourceCandidates(): string[] {
  return [
    join(process.resourcesPath, 'onboarding-guide', GUIDE_FOLDER_NAME),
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

async function registerExampleDatabase(
  workspacePath: string,
  guideTargetPath: string
): Promise<void> {
  const databasePath = join(guideTargetPath, EXAMPLE_DATABASE_FOLDER_NAME)
  if (!existsSync(databasePath)) return

  const db = await getDatabaseDb(workspacePath)
  const folderPath = relative(workspacePath, databasePath).split(sep).join('/')
  if (!folderPath || folderPath.startsWith('..')) return
  if (getDatabaseByFolderPath(db, folderPath)) return

  const database = createDatabaseRecord(db, {
    folderPath,
    name: EXAMPLE_DATABASE_FOLDER_NAME,
    schema: EXAMPLE_DATABASE_SCHEMA,
    viewType: 'kanban',
    viewConfig: {
      type: 'kanban',
      config: {
        groupColumnId: 'status',
        cardFieldIds: ['owner', 'due', 'priority']
      }
    }
  })
  await syncDatabaseFromDisk(db, workspacePath, database)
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
    await copyBundledDirectory(sourcePath, targetPath)
    await registerExampleDatabase(workspacePath, targetPath)
  } catch (error) {
    console.warn('[OnboardingGuide] Failed to seed guide:', error)
  }
}

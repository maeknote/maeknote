import { realpath, stat } from 'node:fs/promises'
import type { FileDiskStat } from '../../shared/types'
import { isPathWithinWorkspace } from './workspacePathsExist'

/** Batch metadata checks use the same workspace boundary as pathsExist. */
export async function workspaceStatBatch(
  root: string | null | undefined,
  paths: string[]
): Promise<Array<FileDiskStat | null>> {
  if (!Array.isArray(paths) || paths.length > 256) throw new Error('Invalid stat batch')
  return Promise.all(
    paths.map(async (path) => {
      if (!root || typeof path !== 'string' || !isPathWithinWorkspace(root, path)) return null
      try {
        const [realRoot, realTarget] = await Promise.all([realpath(root), realpath(path)])
        if (!isPathWithinWorkspace(realRoot, realTarget)) return null
        const info = await stat(realTarget)
        return info.isFile() ? { mtimeMs: Math.floor(info.mtimeMs), size: info.size } : null
      } catch {
        return null
      }
    })
  )
}

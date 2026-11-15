import { access, realpath } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import type { PathsExistOptions } from '@shared/types'
import { createExactCaseProbe } from './exactPath'

export function isPathWithinWorkspace(workspacePath: string, targetPath: string): boolean {
  const normalizedWorkspacePath = resolve(workspacePath)
  const normalizedTargetPath = resolve(targetPath)
  return (
    normalizedTargetPath === normalizedWorkspacePath ||
    normalizedTargetPath.startsWith(normalizedWorkspacePath + sep)
  )
}

export async function workspacePathsExist(
  root: string | null | undefined,
  paths: string[],
  options?: PathsExistOptions
): Promise<boolean[]> {
  const probe = createExactCaseProbe()
  return Promise.all(
    paths.map(async (path) => {
      if (typeof path !== 'string' || !root) return false
      if (!isPathWithinWorkspace(root, path)) {
        if (options?.match !== 'openable') return false
        // The filesystem may accept another Unicode/case spelling of the root.
        // Compare real paths before treating that spelling as outside the workspace.
        try {
          const [realRoot, realTarget] = await Promise.all([realpath(root), realpath(path)])
          if (!isPathWithinWorkspace(realRoot, realTarget)) return false
        } catch {
          return false
        }
      }
      if (options?.match !== 'openable') return probe.exists(path)
      return access(path).then(
        () => true,
        () => false
      )
    })
  )
}

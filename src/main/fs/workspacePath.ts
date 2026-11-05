import { lstat, realpath } from 'fs/promises'
import { isAbsolute, join, relative, sep } from 'path'

export class WorkspacePathError extends Error {
  constructor(readonly reason: 'outside' | 'symlink') {
    super(
      reason === 'outside' ? 'Path is outside the workspace' : 'Symbolic links are not supported'
    )
  }
}

/** Validate an existing workspace path without following directory aliases. */
export async function assertWorkspacePath(root: string, target: string): Promise<string> {
  const rel = relative(root, target)
  if (isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`))
    throw new WorkspacePathError('outside')
  let current = root
  for (const part of rel.split(sep).filter(Boolean)) {
    current = join(current, part)
    if ((await lstat(current)).isSymbolicLink()) throw new WorkspacePathError('symlink')
  }
  const actualPath = await realpath(target)
  const actual = relative(await realpath(root), actualPath)
  if (isAbsolute(actual) || actual === '..' || actual.startsWith(`..${sep}`))
    throw new WorkspacePathError('outside')
  return actualPath
}

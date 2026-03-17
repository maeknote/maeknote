import type { FileNode } from '@shared/types'

interface ResolveCreateTargetDirOptions {
  rootPath: string | null
  files: FileNode[]
  createContextDir: string | null
}

export function resolveCreateTargetDir({
  rootPath,
  files,
  createContextDir,
}: ResolveCreateTargetDirOptions): string | null {
  if (!rootPath) return null
  if (!createContextDir || createContextDir === rootPath) return rootPath

  const contextNode = files.find((file) => file.id === createContextDir)
  if (contextNode?.isDir) {
    return contextNode.id
  }

  return rootPath
}


import type { DatabaseMeta } from './types'

/**
 * The workspace database ("All notes") is the one registered at the workspace
 * root (folder path ''). Its manifest has the same format as a folder
 * database's, so the root location is the only thing that tells them apart.
 * Code that treats a database as a folder (tree nodes, watch scope, rename,
 * delete) must skip it.
 */
export function isWorkspaceDatabase(database: Pick<DatabaseMeta, 'folderPath'>): boolean {
  return !database.folderPath.split('/').some(Boolean)
}

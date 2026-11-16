// Folders read only when opened (`deferredFolders` in explorer settings).
//
// The scan returns such a folder as a node with `deferred: true` and no
// children. Until the tree reads it, nothing below it is in the tree, so
// changes there are dropped rather than shown as a partial folder.

import type { FileChangeList, FileNode } from '@shared/types'

const unloadedMemo = new WeakMap<readonly FileNode[], ReadonlySet<string>>()

/** Ids of deferred folders whose contents are not in `rawFiles` yet. */
export function unloadedDeferredFolders(rawFiles: readonly FileNode[]): ReadonlySet<string> {
  let unloaded = unloadedMemo.get(rawFiles)
  if (!unloaded) {
    unloaded = new Set(rawFiles.filter((node) => node.deferred).map((node) => node.id))
    unloadedMemo.set(rawFiles, unloaded)
  }
  return unloaded
}

/** Whether `path` lies strictly inside one of `folders`. */
export function isInsideAny(path: string, folders: ReadonlySet<string>): boolean {
  if (folders.size === 0) return false
  for (let index = path.lastIndexOf('/'); index > 0; index = path.lastIndexOf('/', index - 1))
    if (folders.has(path.slice(0, index))) return true
  return false
}

/** The batch without changes inside unread folders (the same object when none are dropped). */
export function dropUnderUnloaded(
  changeList: FileChangeList,
  unloaded: ReadonlySet<string>
): FileChangeList {
  if (unloaded.size === 0) return changeList
  const changes = changeList.changes.filter(
    (change) => !isInsideAny(change.node?.id ?? change.path ?? '', unloaded)
  )
  return changes.length === changeList.changes.length ? changeList : { ...changeList, changes }
}

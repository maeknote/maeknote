// Surgical Update - Applies file changes to the flat FileNode array
// Only modifies the nodes that changed, preserving array stability

import type { FileNode, FileChangeList, ApplyChangesResult } from '@shared/types'

/**
 * Apply a change list to a flat FileNode array using surgical operations.
 *
 * Key principles:
 * 1. Deletions are processed first (deepest to shallowest)
 * 2. Additions are inserted maintaining sort order
 * 3. Array mutations use splice/push for efficiency
 */
export function applyChanges(files: FileNode[], changeList: FileChangeList): ApplyChangesResult {
  // Create mutable copy
  const result = [...files]
  let added = 0
  let deleted = 0
  const orphanParentSet = new Set<string>()

  // Build index for O(1) lookups
  const indexById = new Map<string, number>()
  result.forEach((node, idx) => indexById.set(node.id, idx))

  for (const change of changeList.changes) {
    switch (change.op) {
      case 'delete': {
        if (!change.path) continue

        // Find all nodes to delete (the path and all descendants)
        const toDelete = findDescendants(result, change.path, indexById)

        // Sort indices in descending order for safe splicing
        toDelete.sort((a, b) => b - a)

        for (const idx of toDelete) {
          const removed = result.splice(idx, 1)[0]
          indexById.delete(removed.id)
          deleted++
        }

        // Rebuild index after deletions (indices shifted)
        rebuildIndex(result, indexById)
        break
      }

      case 'add': {
        if (!change.node) continue

        const existingIndex = indexById.get(change.node.id)
        if (existingIndex !== undefined) {
          const existing = result[existingIndex]
          const nextNode = { ...existing, ...change.node }
          if (
            existing.isMeeting !== nextNode.isMeeting ||
            existing.isDatabase !== nextNode.isDatabase ||
            existing.isWorkspaceSettings !== nextNode.isWorkspaceSettings ||
            existing.workspaceSettingsKind !== nextNode.workspaceSettingsKind
          ) {
            result[existingIndex] = nextNode
          }
          continue
        }

        // Find insertion point to maintain sort order
        const insertIdx = findInsertionPoint(result, change.node)

        // Insert node
        result.splice(insertIdx, 0, change.node)

        // Rebuild index after insertion
        rebuildIndex(result, indexById)
        added++

        // Detect orphan: parent path is set but not present in the tree.
        // chokidar can drop `addDir` on macOS, leaving children unreachable
        // because `buildTree` silently discards nodes whose parent lookup
        // fails. Surface the missing parent so the caller can rescan it.
        const parentId = change.node.parent
        if (parentId !== null && !indexById.has(parentId)) {
          orphanParentSet.add(parentId)
        }
        break
      }
    }
  }

  return {
    files: result,
    added,
    deleted,
    orphanParents: Array.from(orphanParentSet)
  }
}

/**
 * Find indices of a path and all its descendants
 */
function findDescendants(
  files: FileNode[],
  path: string,
  indexById: Map<string, number>
): number[] {
  const indices: number[] = []
  const pathWithSlash = path + '/'

  // First, find the exact match
  const exactIdx = indexById.get(path)
  if (exactIdx !== undefined) {
    indices.push(exactIdx)
  }

  // Then find all descendants
  for (let i = 0; i < files.length; i++) {
    if (files[i].id.startsWith(pathWithSlash)) {
      indices.push(i)
    }
  }

  return indices
}

/**
 * Find insertion point to maintain sort order (directories first, then alphabetical)
 */
function findInsertionPoint(files: FileNode[], node: FileNode): number {
  // Find siblings (same parent)
  const parentPath = node.parent

  // Find the range of siblings
  let siblingStart = -1
  let siblingEnd = files.length

  for (let i = 0; i < files.length; i++) {
    const current = files[i]
    if (current.parent === parentPath) {
      if (siblingStart === -1) siblingStart = i
      siblingEnd = i + 1
    }
  }

  // If no siblings, find where to insert based on parent position
  if (siblingStart === -1) {
    if (parentPath === null) {
      // Root level - insert at end
      return files.length
    }
    // Find parent and insert right after it
    for (let i = 0; i < files.length; i++) {
      if (files[i].id === parentPath) {
        return i + 1
      }
    }
    return files.length
  }

  // Binary search among siblings for correct position
  let start = siblingStart
  let end = siblingEnd

  while (start < end) {
    const mid = Math.floor((start + end) / 2)
    const midNode = files[mid]

    // Skip non-siblings
    if (midNode.parent !== parentPath) {
      start = mid + 1
      continue
    }

    const compare = compareNodes(node, midNode)

    if (compare < 0) {
      end = mid
    } else {
      start = mid + 1
    }
  }

  return start
}

/**
 * Compare two nodes for sorting (directories first, then alphabetical)
 */
function compareNodes(a: FileNode, b: FileNode): number {
  // Directories first
  if (a.isDir !== b.isDir) {
    return a.isDir ? -1 : 1
  }
  // Alphabetical (case-insensitive)
  return a.name.toLowerCase().localeCompare(b.name.toLowerCase())
}

/**
 * Rebuild the id -> index map
 */
function rebuildIndex(files: FileNode[], indexById: Map<string, number>): void {
  indexById.clear()
  files.forEach((node, idx) => indexById.set(node.id, idx))
}

// useRequestTrash - Opens the shared trash confirmation for explorer nodes

import { useCallback } from 'react'
import { useToast } from '@renderer/shared/components'
import { useWorkspaceStore } from '../stores/workspaceStore'
import { useTrashConfirmStore } from '../stores/trashConfirmStore'
import type { FileNode } from '../types'
import {
  getWorkspaceSettingsDefinitionForPath,
  isWorkspaceSettingsPath,
  WORKSPACE_SETTINGS_MANAGED_MESSAGE
} from '../utils/workspaceSettings'

/**
 * Returns a function that asks for confirmation before moving nodes to Trash.
 * Managed workspace-settings folders are skipped with the existing info toast.
 */
export function useRequestTrash(): (nodes: Pick<FileNode, 'id' | 'name'>[]) => void {
  const { showToast } = useToast()

  return useCallback(
    (nodes) => {
      const rootPath = useWorkspaceStore.getState().rootPath
      const deletable = nodes.filter((node) => {
        if (!rootPath || !isWorkspaceSettingsPath(node.id, rootPath)) return true
        showToast(
          getWorkspaceSettingsDefinitionForPath(node.id, rootPath)?.managedMessage ??
            WORKSPACE_SETTINGS_MANAGED_MESSAGE,
          'info'
        )
        return false
      })
      useTrashConfirmStore
        .getState()
        .request(deletable.map((node) => ({ path: node.id, name: node.name })))
    },
    [showToast]
  )
}

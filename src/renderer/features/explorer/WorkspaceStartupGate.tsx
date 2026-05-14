import type { ReactElement } from 'react'
import { useEffect, useState } from 'react'
import { basename, dirname } from '@renderer/lib/pathUtils'
import type { FileNode, ScanResult, WindowLaunchContext } from '@shared/types'
import { FirstWorkspaceSetupModal } from './components/FirstWorkspaceSetupModal'
import { useWorkspaceStore } from './stores/workspaceStore'
import { useSettingsStore } from '../settings'
import { useRecentFilesStore } from '../search'
import { prepareWindowWorkspaceContext } from './utils/workspaceContext'

function findLaunchTargetNode(
  scanResult: ScanResult,
  launchContext: WindowLaunchContext
): FileNode | null {
  return scanResult.files.find((file) => file.id === launchContext.targetPath) ?? null
}

function resolveExplorerSelectionTarget(
  scanResult: ScanResult,
  launchContext: WindowLaunchContext
): FileNode | null {
  const targetNode = findLaunchTargetNode(scanResult, launchContext)
  if (!targetNode) return null

  if (launchContext.targetKind === 'folder') {
    return targetNode
  }

  if (launchContext.targetKind === 'file') {
    const parentPath = targetNode.parent
    if (!parentPath || parentPath === scanResult.rootPath) {
      return null
    }

    return scanResult.files.find((file) => file.id === parentPath && file.isDir) ?? null
  }

  return null
}

export function WorkspaceStartupGate(): ReactElement {
  const setWorkspace = useWorkspaceStore((state) => state.setWorkspace)
  const setRestoring = useWorkspaceStore((state) => state.setRestoring)
  const setSelectedFile = useWorkspaceStore((state) => state.setSelectedFile)
  const setFileOpenIntent = useWorkspaceStore((state) => state.setFileOpenIntent)
  const setFocusNodeId = useWorkspaceStore((state) => state.setFocusNodeId)
  const addMaekWorkspace = useSettingsStore((state) => state.addMaekWorkspace)

  const [isSetupOpen, setIsSetupOpen] = useState(false)
  const [selectedRootPath, setSelectedRootPath] = useState('')
  const [folderName, setFolderName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isPickingLocation, setIsPickingLocation] = useState(false)
  const [isCreatingWorkspace, setIsCreatingWorkspace] = useState(false)

  useEffect(() => {
    let cancelled = false

    async function openWorkspace(path: string): Promise<ScanResult | null> {
      const result = await window.api.openWorkspacePath(path)
      if (!result.success || cancelled) return null

      const initResult = await window.api.initMaek(path)
      if (initResult.success && !cancelled) {
        const workspace = { path, name: basename(path) }
        await window.api.registerWorkspace(workspace)
        addMaekWorkspace(workspace)
      }

      await window.api.setLastWorkspace(path)
      await prepareWindowWorkspaceContext(result.data.rootPath)

      const recentResult = await window.api.loadRecentFiles(path)
      if (!cancelled) {
        const data = recentResult.success ? recentResult.data : null
        useRecentFilesStore.getState().hydrate(path, data)
        const existingIds = new Set(result.data.files.map((f) => f.id))
        useRecentFilesStore.getState().pruneMissing(existingIds)
      }

      return result.data
    }

    function applyLaunchTarget(
      scanResult: ScanResult,
      launchContext: WindowLaunchContext | null
    ): void {
      if (!launchContext?.targetPath) return

      if (launchContext.targetKind === 'workspace') {
        setSelectedFile(null)
        setFocusNodeId(null)
        return
      }

      const targetNode = findLaunchTargetNode(scanResult, launchContext)
      if (!targetNode) return

      const explorerTarget = resolveExplorerSelectionTarget(scanResult, launchContext)
      setSelectedFile(explorerTarget)
      setFocusNodeId(explorerTarget?.id ?? null)

      if (launchContext.targetKind === 'file') {
        setFileOpenIntent({
          fileId: targetNode.id,
          fileName: targetNode.name,
          parentName: basename(dirname(targetNode.id)),
          mode: 'pin'
        })
      }
    }

    async function initializeWorkspace(): Promise<void> {
      try {
        const launchContextResult = await window.api.getWindowLaunchContext()
        const launchContext = launchContextResult.success ? launchContextResult.context : null

        if (launchContext?.workspacePath) {
          const scanResult = await openWorkspace(launchContext.workspacePath)
          if (scanResult && !cancelled) {
            setWorkspace(scanResult)
            applyLaunchTarget(scanResult, launchContext)
            return
          }
        }

        const bootstrapState = await window.api.getWorkspaceBootstrapState()
        if (!bootstrapState.success) {
          console.error('Failed to load workspace bootstrap state:', bootstrapState.error)
          return
        }

        if (bootstrapState.state.requiresSetup) {
          if (cancelled) return
          setSelectedRootPath(bootstrapState.state.suggestedRootPath)
          setFolderName(bootstrapState.state.defaultFolderName)
          setError(null)
          setIsSetupOpen(true)
          return
        }

        const { valid, path } = await window.api.getLastWorkspace()
        if (!valid || !path || cancelled) return

        const scanResult = await openWorkspace(path)
        if (scanResult && !cancelled) {
          setWorkspace(scanResult)
        }
      } catch (err) {
        console.error('Failed to initialize workspace startup:', err)
      } finally {
        if (!cancelled) {
          setRestoring(false)
        }
      }
    }

    void initializeWorkspace()

    return () => {
      cancelled = true
    }
  }, [
    addMaekWorkspace,
    setFileOpenIntent,
    setFocusNodeId,
    setRestoring,
    setSelectedFile,
    setWorkspace
  ])

  async function handleChooseLocation(): Promise<void> {
    setIsPickingLocation(true)
    setError(null)

    try {
      const result = await window.api.pickDirectory({
        defaultPath: selectedRootPath,
        title: 'Select a parent folder for your first workspace'
      })

      if (result.success) {
        setSelectedRootPath(result.path)
      } else if (!result.cancelled) {
        setError(result.error)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to pick a folder')
    } finally {
      setIsPickingLocation(false)
    }
  }

  async function handleCreateWorkspace(): Promise<void> {
    setIsCreatingWorkspace(true)
    setError(null)

    try {
      const result = await window.api.createInitialWorkspace({
        parentPath: selectedRootPath,
        folderName
      })

      if (!result.success) {
        setError(result.error)
        return
      }

      addMaekWorkspace(result.workspace)
      await prepareWindowWorkspaceContext(result.workspace.path)
      setWorkspace(result.data)
      await window.api.setLastWorkspace(result.workspace.path)
      setIsSetupOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create workspace')
    } finally {
      setIsCreatingWorkspace(false)
    }
  }

  return (
    <FirstWorkspaceSetupModal
      isOpen={isSetupOpen}
      rootPath={selectedRootPath}
      folderName={folderName}
      error={error}
      isPickingLocation={isPickingLocation}
      isCreatingWorkspace={isCreatingWorkspace}
      onFolderNameChange={setFolderName}
      onChooseLocation={() => void handleChooseLocation()}
      onCreate={() => void handleCreateWorkspace()}
    />
  )
}

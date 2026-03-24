import type { ReactElement } from 'react'
import { useEffect, useState } from 'react'
import { FirstWorkspaceSetupModal } from './components/FirstWorkspaceSetupModal'
import { useWorkspaceStore } from './stores/workspaceStore'
import { useSettingsStore } from '../settings'

export function WorkspaceStartupGate(): ReactElement {
  const setWorkspace = useWorkspaceStore((state) => state.setWorkspace)
  const setRestoring = useWorkspaceStore((state) => state.setRestoring)
  const addMaekWorkspace = useSettingsStore((state) => state.addMaekWorkspace)

  const [isSetupOpen, setIsSetupOpen] = useState(false)
  const [selectedRootPath, setSelectedRootPath] = useState('')
  const [folderName, setFolderName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isPickingLocation, setIsPickingLocation] = useState(false)
  const [isCreatingWorkspace, setIsCreatingWorkspace] = useState(false)

  useEffect(() => {
    let cancelled = false

    async function initializeWorkspace(): Promise<void> {
      try {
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

        const result = await window.api.openWorkspacePath(path)
        if (!result.success || cancelled) return

        const initResult = await window.api.initMaek(path)
        if (initResult.success && !cancelled) {
          const workspace = { path, name: initResult.config.name }
          await window.api.registerWorkspace(workspace)
          addMaekWorkspace(workspace)
        }

        if (!cancelled) {
          setWorkspace(result.data)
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
  }, [addMaekWorkspace, setRestoring, setWorkspace])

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
      setWorkspace(result.data)
      setIsSetupOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create workspace')
    } finally {
      setIsCreatingWorkspace(false)
    }
  }

  function handleSkip(): void {
    setError(null)
    setIsSetupOpen(false)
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
      onSkip={handleSkip}
    />
  )
}

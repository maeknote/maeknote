import { useToast } from '@renderer/shared/components'
import { useFileWatcher } from './hooks/useFileWatcher'
import { useTreeSync } from './hooks/useTreeSync'
import { useDatabaseRegistry } from './hooks/useDatabaseRegistry'

/** Workspace subscriptions outlive the sidebar and its error boundary. */
export function WorkspaceRuntime(): null {
  const { showToast } = useToast()
  useFileWatcher()
  useTreeSync(showToast)
  useDatabaseRegistry()
  return null
}

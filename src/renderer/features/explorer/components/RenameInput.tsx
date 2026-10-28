import { useEffect, useMemo, useState, type ReactElement } from 'react'
import type { NodeApi } from 'react-arborist'
import type { FileNode as FileNodeType } from '../types'
import { useWorkspaceStore } from '../stores/workspaceStore'
import { useExplorerSettingsStore } from '../stores/explorerSettingsStore'
import { validateFileName } from '../utils/validateFileName'

interface RenameInputProps {
  node: NodeApi<FileNodeType>
  isDir: boolean
}

/**
 * Inline rename input for a tree node.
 *
 * While mounted it flips `treeEditing` on the workspace store so incoming file
 * change batches are deferred and replayed in order once editing ends
 * (VS Code #112293). It validates the typed name on every keystroke: an error
 * keeps edit mode on Enter and cancels on blur; a warning is shown but allows
 * submission.
 */
export function RenameInput({ node, isDir }: RenameInputProps): ReactElement {
  const name = node.data.name
  const [value, setValue] = useState(name)
  const showHiddenFiles = useExplorerSettingsStore((s) => s.showHiddenFiles)

  // Toggle the editing flag for the lifetime of this input.
  useEffect(() => {
    const store = useWorkspaceStore.getState()
    store.setTreeEditing(true)
    return () => useWorkspaceStore.getState().setTreeEditing(false)
  }, [])

  const siblings = useMemo(() => {
    const parentChildren = node.parent?.children ?? []
    return parentChildren.filter((child) => child.id !== node.id).map((child) => child.data.name)
  }, [node.parent, node.id])

  const validation = useMemo(
    () =>
      validateFileName({
        name: value,
        currentName: name,
        siblings,
        isDir,
        showHiddenFiles
      }),
    [value, name, siblings, isDir, showHiddenFiles]
  )
  const hasError = validation?.severity === 'error'

  return (
    <div className="flex-1 min-w-0 flex flex-col">
      <input
        autoFocus
        value={value}
        aria-invalid={hasError}
        className="w-full min-w-0 text-sm bg-surface border border-maek-red/50 rounded px-1 py-0 outline-none focus:border-maek-red"
        onFocus={(e) => {
          if (!isDir) {
            const dotIndex = name.lastIndexOf('.')
            e.target.setSelectionRange(0, dotIndex > 0 ? dotIndex : name.length)
          } else {
            e.target.select()
          }
        }}
        onChange={(e) => setValue(e.currentTarget.value)}
        onBlur={() => {
          // Blur with an error cancels; otherwise commit the trimmed value.
          if (hasError) node.reset()
          else node.submit(value.trim())
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            if (hasError) return // stay in edit mode
            node.submit(value.trim())
          }
          if (e.key === 'Escape') {
            e.preventDefault()
            node.reset()
          }
        }}
      />
      {validation && (
        <span
          className="mt-0.5 px-1 text-[11px] leading-tight truncate"
          style={{
            color: hasError ? 'var(--color-destructive)' : 'var(--color-muted-text)'
          }}
        >
          {validation.message}
        </span>
      )}
    </div>
  )
}

import { create } from 'zustand'
import { useWorkspaceStore } from '@renderer/features/explorer/stores/workspaceStore'
import {
  inverseSteps,
  snapshotTokens,
  validateActions,
  validationPlan,
  type FileUndoEntry,
  type FileUndoStep,
  type UndoAction
} from '../utils/fileUndoOps'

interface FileUndoState {
  undoStack: FileUndoEntry[]
  redoStack: FileUndoEntry[]
  busy: boolean
  pending: 'undo' | 'redo' | null
  record: (label: string, steps: FileUndoStep[]) => void
  clearRedo: () => void
  clear: () => void
  request: (direction: 'undo' | 'redo') => void
  run: (
    direction: 'undo' | 'redo',
    execute: (action: UndoAction) => Promise<FileUndoStep>,
    notify: (message: string, redo: boolean) => void
  ) => Promise<void>
}
function release(entries: FileUndoEntry[]): void {
  const tokens = snapshotTokens(entries)
  if (tokens.length) void window.api.discardSnapshots(tokens).catch(console.error)
}
export const useFileUndoStore = create<FileUndoState>((set, get) => ({
  undoStack: [],
  redoStack: [],
  busy: false,
  pending: null,
  record: (label, steps) => {
    if (!steps.length) return
    const root = useWorkspaceStore.getState().rootPath
    const prefix = root === '/' ? '/' : `${root}/`
    if (
      !root ||
      steps.some((step) =>
        (step.kind === 'move'
          ? [step.from, step.to]
          : [step.kind === 'copy' ? step.created : step.path]
        ).some((path) => !path.startsWith(prefix))
      )
    ) {
      release([{ id: '', label, steps, destructiveUndo: false, createdAt: Date.now() }])
      return
    }
    const state = get()
    release(state.redoStack)
    // Inline rename belongs to the immediately preceding creation.
    const previous = state.undoStack.at(-1)
    const move = steps.length === 1 && steps[0].kind === 'move' ? steps[0] : null
    if (
      move &&
      label.startsWith('Rename ') &&
      previous?.steps.length === 1 &&
      previous.steps[0].kind === 'create' &&
      previous.steps[0].path === move.from
    ) {
      const entry = {
        ...previous,
        steps: [{ ...previous.steps[0], path: move.to }],
        label: `Create ${move.to.split('/').pop()}`
      }
      set({ undoStack: [...state.undoStack.slice(0, -1), entry], redoStack: [] })
      return
    }
    const entry: FileUndoEntry = {
      id: crypto.randomUUID(),
      label,
      steps,
      destructiveUndo: steps.some((s) => s.kind === 'create' || s.kind === 'copy'),
      createdAt: Date.now()
    }
    const stack = [...state.undoStack, entry]
    release(stack.slice(0, -50))
    set({ undoStack: stack.slice(-50), redoStack: [] })
  },
  clearRedo: () => {
    release(get().redoStack)
    set({ redoStack: [] })
  },
  clear: () => {
    release([...get().undoStack, ...get().redoStack])
    set({ undoStack: [], redoStack: [], pending: null })
  },
  request: (pending) => {
    if (
      get().busy ||
      get().pending ||
      useWorkspaceStore.getState().pendingEditNodeId ||
      useWorkspaceStore.getState().treeEditing ||
      document.querySelector('[role="tree"] input')
    )
      return
    set({ pending })
  },
  run: async (direction, execute, notify) => {
    if (get().busy || useWorkspaceStore.getState().treeEditing) return
    const key = direction === 'undo' ? 'undoStack' : 'redoStack'
    const other = direction === 'undo' ? 'redoStack' : 'undoStack'
    const entry = get()[key].at(-1)
    if (!entry) {
      set({ pending: null })
      return
    }
    const root = useWorkspaceStore.getState().rootPath
    const actions = inverseSteps(entry.steps)
    const applied: FileUndoStep[] = []
    set({ busy: true, pending: null })
    try {
      const plan = validationPlan(actions)
      const invalid = validateActions(
        actions,
        await window.api.validateFileUndo(plan.paths, plan.tokens)
      )
      if (
        invalid &&
        actions.some(
          (action) => action.kind === 'trash' && action.path === invalid && action.fingerprint
        )
      )
        throw new Error(
          "This file has changed since it was created. Delete it instead if you don't need it."
        )
      if (invalid)
        throw new Error(
          `Can't ${direction} "${entry.label}": "${invalid.split('/').pop()}" was changed outside the app or its snapshot expired.`
        )
      for (const action of actions) {
        if (root !== useWorkspaceStore.getState().rootPath)
          throw new Error('Workspace changed during undo')
        applied.push(await execute(action))
      }
      if (root !== useWorkspaceStore.getState().rootPath) {
        release([{ ...entry, steps: applied }])
        return
      }
      const canRedo = !entry.steps.some((s) => s.kind === 'copy')
      const reversed = {
        ...entry,
        steps: applied,
        destructiveUndo: applied.some(
          (s) => s.kind === 'create' || s.kind === 'copy' || s.kind === 'restored'
        )
      }
      release([entry])
      set({
        [key]: get()[key].filter((item) => item.id !== entry.id),
        [other]: canRedo ? [...get()[other], reversed].slice(-50) : get()[other]
      })
      if (!canRedo) release([reversed])
      notify(
        `${direction === 'undo' ? 'Undid' : 'Redid'} ${entry.label}${canRedo ? '' : '. Can’t redo copied items.'}`,
        direction === 'undo' && canRedo
      )
    } catch (error) {
      let rollbackFailed = false
      for (const action of root === useWorkspaceStore.getState().rootPath
        ? inverseSteps(applied)
        : []) {
        try {
          const reverted = await execute(action)
          release([{ ...entry, steps: [reverted] }])
        } catch (rollbackError) {
          rollbackFailed = true
          console.error('Undo rollback failed', rollbackError)
        }
      }
      release([entry, { ...entry, steps: applied }])
      set({ [key]: get()[key].filter((item) => item.id !== entry.id) })
      notify(
        `${error instanceof Error ? error.message : `Can't ${direction} this operation`}${rollbackFailed ? ' Some items could not be rolled back; check the file tree and Trash.' : ''}`,
        false
      )
    } finally {
      set({ busy: false })
    }
  }
}))
useWorkspaceStore.subscribe((state, previous) => {
  if (state.rootPath !== previous.rootPath) useFileUndoStore.getState().clear()
})

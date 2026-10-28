import type { FolderAppearance, UndoValidationResult } from '@shared/types'

export interface FileUndoMetadata {
  favorites: Array<{ path: string; before: string | null }>
  appearances: Array<{ path: string; value: FolderAppearance }>
  headings: Record<string, string[]>
}
export type FileUndoStep =
  | { kind: 'move'; from: string; to: string; databaseId?: string }
  | { kind: 'create'; path: string; isDir: boolean; fingerprint: string }
  | { kind: 'copy'; created: string }
  | { kind: 'restored'; path: string; fingerprint?: string }
  | {
      kind: 'delete'
      path: string
      snapshotToken: string | null
      fingerprint?: string
      metadata?: FileUndoMetadata
    }
export interface FileUndoEntry {
  id: string
  label: string
  steps: FileUndoStep[]
  destructiveUndo: boolean
  createdAt: number
}
export type UndoAction =
  | { kind: 'move'; from: string; to: string; databaseId?: string }
  | { kind: 'trash'; path: string; fingerprint?: string; allowMissingSnapshot?: boolean }
  | {
      kind: 'restore'
      path: string
      token: string
      fingerprint?: string
      metadata?: FileUndoMetadata
    }

export function inverseSteps(steps: FileUndoStep[]): UndoAction[] {
  return [...steps].reverse().map((step) => {
    switch (step.kind) {
      case 'move':
        return { ...step, from: step.to, to: step.from }
      case 'create':
        return { kind: 'trash', path: step.path, fingerprint: step.fingerprint }
      case 'restored':
        return {
          kind: 'trash',
          path: step.path,
          ...(step.fingerprint ? { fingerprint: step.fingerprint } : {})
        }
      case 'copy':
        return { kind: 'trash', path: step.created, allowMissingSnapshot: true }
      case 'delete':
        return {
          kind: 'restore',
          path: step.path,
          token: step.snapshotToken ?? '',
          ...(step.metadata ? { metadata: step.metadata } : {}),
          ...(step.fingerprint ? { fingerprint: step.fingerprint } : {})
        }
    }
  })
}
export function validationPlan(actions: UndoAction[]): { paths: string[]; tokens: string[] } {
  return {
    paths: [
      ...new Set(
        actions.flatMap((action) =>
          action.kind === 'move' ? [action.from, action.to] : [action.path]
        )
      )
    ],
    tokens: actions.flatMap((action) => (action.kind === 'restore' ? [action.token] : []))
  }
}
// Simulate the whole group before touching disk, including chained moves.
export function validateActions(actions: UndoAction[], state: UndoValidationResult): string | null {
  const paths = structuredClone(state.paths)
  for (const action of actions) {
    if (action.kind === 'move') {
      if (
        !paths[action.from]?.exists ||
        (paths[action.to]?.occupied &&
          !(action.from.toLowerCase() === action.to.toLowerCase() && !paths[action.to]?.exists))
      )
        return action.from
      paths[action.to] = paths[action.from]
      paths[action.from] = { exists: false, occupied: false, fingerprint: null }
    } else if (action.kind === 'trash') {
      if (
        !paths[action.path]?.exists ||
        (action.fingerprint && paths[action.path].fingerprint !== action.fingerprint)
      )
        return action.path
      paths[action.path] = { exists: false, occupied: false, fingerprint: null }
    } else {
      if (paths[action.path]?.occupied || !state.tokens[action.token]) return action.path
      paths[action.path] = { exists: true, occupied: true, fingerprint: null }
    }
  }
  return null
}
export function snapshotTokens(entries: FileUndoEntry[]): string[] {
  return entries.flatMap((entry) =>
    entry.steps.flatMap((step) =>
      step.kind === 'delete' && step.snapshotToken ? [step.snapshotToken] : []
    )
  )
}

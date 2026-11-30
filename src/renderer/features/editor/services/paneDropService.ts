import { pathKey } from '@shared/pathKey'
import { getTreeIndex, useWorkspaceStore } from '@renderer/features/explorer'
import type { PaneDragSource } from '@renderer/shared/stores/paneDragStore'
import type { PersistedViewGroup } from '@shared/types'
import { createTabSessionId, useTabStore } from '../stores/tabStore'
import { flushEditBuffers } from './editBuffers'
import {
  resolvePaneDrop,
  relocatePanes,
  paneDropViewKey,
  type PaneDropIntent,
  type PaneDropPointer
} from '../utils/paneDrop'
import { resolveTabOpenPayload } from '../utils/openFileTab'
import { createDatabaseTabOpenPayload } from '../utils/readFileView'
import type { TabItem } from '../types'

export function paneDropFile(
  source: PaneDragSource
):
  | { id: string; name: string; parent: string | null; isDir: boolean; isDatabase?: boolean }
  | undefined {
  if (source.kind !== 'files' || source.ids.length !== 1) return undefined
  const workspace = useWorkspaceStore.getState()
  const file = getTreeIndex(workspace.rawFiles).get(source.ids[0])
  if (!file) return undefined
  return {
    ...file,
    isDatabase:
      workspace.databases.some(
        (database) => pathKey(`${workspace.rootPath}/${database.folderPath}`) === pathKey(file.id)
      ) || file.isDatabase
  }
}

/** A tab bar drag: a single tab can go into a pane, a split tab only reorders. */
export function tabDragSource(viewId: string): PaneDragSource {
  const state = useTabStore.getState()
  const view = state.viewGroups.find((item) => item.id === viewId)
  const documentId = view?.panes.length === 1 ? view.panes[0].activeTabId : null
  const document = documentId ? state.tabs.find((tab) => tab.id === documentId) : undefined
  return document
    ? { kind: 'view', name: document.name, single: { viewId, documentId: document.id } }
    : { kind: 'view', name: 'View' }
}

let applying = false
export type PaneDropResult =
  | { status: 'applied'; paneId: string }
  | { status: 'cancelled' }
  | { status: 'failed'; message: string }

export async function applyPaneDrop(args: {
  view: PersistedViewGroup
  source: PaneDragSource
  hoveredId: string
  preview: PaneDropIntent
  pointer?: PaneDropPointer
}): Promise<PaneDropResult> {
  if (applying) return { status: 'cancelled' }
  applying = true
  const workspace = useWorkspaceStore.getState().rootPath
  const file = paneDropFile(args.source)
  let cancelled = false
  const single = args.source.kind === 'view' ? args.source.single : undefined
  const valid = (): boolean => {
    const state = useTabStore.getState()
    // A dragged single tab must still be open, single, and showing the same note.
    const from = single && state.viewGroups.find((view) => view.id === single.viewId)
    return (
      !cancelled &&
      (!single ||
        (!!from && from.panes.length === 1 && from.panes[0].activeTabId === single.documentId)) &&
      state.activeViewGroupId === args.view.id &&
      paneDropViewKey(state.viewGroups.find((view) => view.id === args.view.id)) ===
        paneDropViewKey(args.view) &&
      useWorkspaceStore.getState().rootPath === workspace &&
      JSON.stringify(
        resolvePaneDrop(
          args.view,
          args.source,
          args.hoveredId,
          paneDropFile(args.source),
          args.pointer
        )
      ) === JSON.stringify(args.preview)
    )
  }
  const cancelStale = (): void => {
    if (!valid()) cancelled = true
  }
  const stopViews = useTabStore.subscribe(cancelStale)
  const stopWorkspace = useWorkspaceStore.subscribe(cancelStale)
  try {
    if (!valid()) return { status: 'cancelled' }
    const intent = args.preview
    if (intent.kind === 'invalid' || intent.kind === 'same') return { status: 'cancelled' }
    const documents = useTabStore
      .getState()
      .tabs.filter(
        (tab) =>
          args.view.panes.some((pane) => pane.activeTabId === tab.id) ||
          (args.source.kind === 'files' &&
            args.source.ids.some((id) => pathKey(id) === pathKey(tab.id))) ||
          tab.id === single?.documentId
      )
    await Promise.all(documents.map((tab) => flushEditBuffers(tab.sessionId)))
    if (!valid()) return { status: 'cancelled' }
    let panes = args.view.panes
    let tree = args.view.tree
    let activePaneId = intent.targetId
    let document: TabItem | undefined
    let removeViewId: string | undefined
    // A single tab is already open; an explorer file may need reading first.
    const load = async (documentId: string): Promise<TabItem | null> => {
      const existing = useTabStore
        .getState()
        .tabs.find((tab) => pathKey(tab.id) === pathKey(documentId))
      if (existing) return existing
      if (!file) return null
      const payload = file.isDatabase
        ? createDatabaseTabOpenPayload()
        : await resolveTabOpenPayload(file.id)
      if (!payload) return null
      return {
        ...payload,
        id: file.id,
        name: file.name,
        parentName: file.parent?.split('/').pop() ?? '',
        sessionId: createTabSessionId(),
        savedBodyContent: payload.bodyContent,
        previewNonce: 0,
        isEphemeral: false,
        diskNormalizedBody: ''
      }
    }
    switch (intent.kind) {
      case 'move':
      case 'swap':
        ;({ panes, tree } = relocatePanes(args.view, intent))
        activePaneId = intent.sourceId
        break
      case 'relocate':
        tree = intent.tree
        activePaneId = intent.sourceId
        break
      case 'focus':
        break
      case 'open':
      case 'replace':
      case 'split': {
        const loaded = await load(intent.documentId)
        if (!loaded)
          throw new Error(
            intent.kind === 'split'
              ? 'Could not split this pane. Try Open to Side in the split menu.'
              : 'Could not open this note. Try Change Note in the pane actions menu.'
          )
        if (!valid()) return { status: 'cancelled' }
        document = loaded
        const documentId = loaded.id
        const entry = { tabIds: [documentId], activeTabId: documentId }
        if (intent.kind === 'split') {
          panes = [...panes, { id: intent.newPaneId, ...entry }]
          tree = intent.tree
          activePaneId = intent.newPaneId
        } else
          panes = panes.map((pane) => (pane.id === intent.targetId ? { ...pane, ...entry } : pane))
        // Moving a single tab into the split takes it out of the tab bar; Option keeps it.
        if (intent.fromViewId && !intent.copy) removeViewId = intent.fromViewId
        break
      }
    }
    if (!valid()) return { status: 'cancelled' }
    const current = useTabStore.getState().viewGroups.find((view) => view.id === args.view.id)
    if (!current) return { status: 'cancelled' }
    return useTabStore
      .getState()
      .commitPaneDrop(current, { panes, tree, activePaneId, document, removeViewId })
      ? { status: 'applied', paneId: activePaneId }
      : { status: 'cancelled' }
  } catch (error) {
    return {
      status: 'failed',
      message:
        error instanceof Error
          ? error.message
          : args.preview.kind === 'split'
            ? 'Could not split this pane. Try Open to Side in the split menu.'
            : 'Could not change this pane. Try Change Note in the pane actions menu.'
    }
  } finally {
    stopViews()
    stopWorkspace()
    applying = false
  }
}

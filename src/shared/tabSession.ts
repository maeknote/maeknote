import { z } from 'zod'
import type { TabSession, PersistedViewGroup, PersistedLayoutNode } from './types'
import { isValidTree, MAX_SPLIT_PANES, presetPaneCount, presetTree, rowTree } from './layoutTree'

export const TAB_SESSION_VERSION = 7
const layout = z.enum(['single', 'columns-2', 'columns-3', 'rows-2', 'rows-3', 'grid-2x2'])
const pane = z.object({
  id: z.string(),
  tabIds: z.array(z.string()),
  activeTabId: z.string().nullable()
})
const node: z.ZodType<PersistedLayoutNode> = z.lazy(() =>
  z.union([
    z.object({ type: z.literal('pane'), paneId: z.string() }),
    z.object({
      type: z.literal('split'),
      id: z.string(),
      direction: z.enum(['row', 'column']),
      sizes: z.array(z.number()),
      children: z.array(node)
    })
  ])
)
const split = z.object({
  layout,
  panes: z.array(pane),
  activePaneId: z.string(),
  sizes: z.record(z.string(), z.array(z.number())).optional()
})
const view = z.object({
  id: z.string(),
  title: z.string(),
  layout: layout.optional(),
  panes: z.array(pane),
  activePaneId: z.string(),
  sizes: z.record(z.string(), z.array(z.number())).optional(),
  tree: node.optional()
})
const schema = z.object({
  version: z.union([
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(5),
    z.literal(6),
    z.literal(7)
  ]),
  tabs: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      parentName: z.string(),
      isEphemeral: z.boolean().optional(),
      isPreview: z.boolean().optional(),
      viewKind: z.string().optional(),
      collapsedHeadings: z.array(z.string()).optional()
    })
  ),
  activeTabId: z.string().nullable().optional(),
  tabGroups: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        color: z.string(),
        tabIds: z.array(z.string()),
        collapsed: z.boolean()
      })
    )
    .optional(),
  viewGroups: z.array(view).optional(),
  activeViewGroupId: z.string().optional(),
  editorSplit: split.optional()
})

/** Parse at the metadata boundary; migration IDs are deterministic for repeatable recovery. */
export function parseTabSession(input: unknown): TabSession | null {
  const result = schema.safeParse(input)
  if (!result.success) return null
  const source = {
    ...result.data,
    tabs: result.data.tabs.map((tab) => ({
      ...tab,
      isEphemeral: tab.isEphemeral ?? tab.isPreview ?? false
    }))
  }
  const documents = new Set(source.tabs.map((tab) => tab.id))
  const groups: PersistedViewGroup[] = []
  const usedIds = new Set<string>()
  let counter = 0
  const unique = (prefix: string): string => {
    let id: string
    do {
      id = `${prefix}-${counter++}`
    } while (usedIds.has(id))
    usedIds.add(id)
    return id
  }
  const incoming = source.viewGroups?.length
    ? source.viewGroups
    : source.editorSplit
      ? [{ ...source.editorSplit, id: 'migrated-view', title: '' }]
      : []
  for (const original of incoming) {
    const candidate =
      source.version < 6 && original.id === source.activeViewGroupId && source.editorSplit
        ? { ...original, ...source.editorSplit }
        : original
    const id = usedIds.has(candidate.id) ? unique('view') : candidate.id
    usedIds.add(id)
    const tree = source.version >= 7 ? candidate.tree : undefined
    const count =
      source.version >= 7
        ? Math.min(MAX_SPLIT_PANES, Math.max(1, candidate.panes.length))
        : presetPaneCount(candidate.layout ?? 'single')
    const seen = new Set<string>()
    const selected = [...candidate.panes].sort(
      (a, b) => Number(b.id === candidate.activePaneId) - Number(a.id === candidate.activePaneId)
    )
    const chosen = new Map<string, string | null>()
    for (const item of selected) {
      const documentId =
        [item.activeTabId, ...item.tabIds].find(
          (key) => key && documents.has(key) && !seen.has(key)
        ) ?? null
      if (documentId) seen.add(documentId)
      chosen.set(item.id, documentId)
    }
    const panes = Array.from({ length: count }, (_, index) => {
      const item = candidate.panes[index]
      const documentId = item ? (chosen.get(item.id) ?? null) : null
      const paneId = source.version >= 6 && item && !usedIds.has(item.id) ? item.id : unique('pane')
      usedIds.add(paneId)
      return { id: paneId, tabIds: documentId ? [documentId] : [], activeTabId: documentId }
    })
    if (!panes.some((item) => item.activeTabId)) continue
    const activeIndex = candidate.panes.findIndex((item) => item.id === candidate.activePaneId)
    const sizes = Object.fromEntries(
      Object.entries(candidate.sizes ?? {})
        .map(([key, values]) => {
          const expected =
            key === 'columns-3' || key === 'rows-3'
              ? 3
              : ['columns-2', 'rows-2', 'grid-2x2', 'grid-2x2-row-0', 'grid-2x2-row-1'].includes(
                    key
                  )
                ? 2
                : 0
          const total = values.reduce((sum, value) => sum + value, 0)
          return [
            key,
            expected > 0 &&
            values.length === expected &&
            values.every((value) => Number.isFinite(value) && value > 0) &&
            Number.isFinite(total)
              ? values.map((value) => (value / total) * 100)
              : []
          ]
        })
        .filter(([, values]) => values.length)
    )
    const paneIds = panes.map((item) => item.id)
    groups.push({
      id,
      title: candidate.title,
      panes,
      activePaneId: panes[Math.max(0, activeIndex)]?.id ?? panes[0].id,
      // A stored tree that no longer matches its panes falls back to an even row.
      tree:
        tree && isValidTree(tree, paneIds)
          ? tree
          : tree
            ? rowTree(paneIds)
            : presetTree(candidate.layout ?? 'single', paneIds, sizes)
    })
  }
  const ensureSingle = (documentId: string): string => {
    const existing = groups.find(
      (group) => group.panes.length === 1 && group.panes[0].activeTabId === documentId
    )
    if (existing) return existing.id
    const id = unique('view')
    const paneId = unique('pane')
    groups.push({
      id,
      title: '',
      panes: [{ id: paneId, tabIds: [documentId], activeTabId: documentId }],
      activePaneId: paneId,
      tree: { type: 'pane', paneId }
    })
    return id
  }
  for (const tab of source.tabs) {
    if (!groups.some((group) => group.panes.some((item) => item.activeTabId === tab.id)))
      ensureSingle(tab.id)
  }
  const tabGroups = (source.tabGroups ?? []).map((group) => ({
    ...group,
    tabIds: group.tabIds.flatMap((id) =>
      source.version < 6
        ? documents.has(id)
          ? [ensureSingle(id)]
          : []
        : groups.some((view) => view.id === id)
          ? [id]
          : []
    )
  }))
  return {
    version: TAB_SESSION_VERSION,
    tabs: source.tabs,
    viewGroups: groups,
    tabGroups,
    activeViewGroupId: groups.some((group) => group.id === source.activeViewGroupId)
      ? source.activeViewGroupId
      : (groups.find((group) => group.panes.some((item) => item.activeTabId === source.activeTabId))
          ?.id ??
        groups[0]?.id ??
        '')
  }
}

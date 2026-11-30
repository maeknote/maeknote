import type { PersistedEditorSplitLayout, PersistedLayoutNode, PersistedLayoutSplit } from './types'

/** A split holds at most this many panes, empty slots included. */
export const MAX_SPLIT_PANES = 4

export type LayoutEdge = 'left' | 'right' | 'top' | 'bottom'
export type LayoutPreset = PersistedEditorSplitLayout

const leaf = (paneId: string): PersistedLayoutNode => ({ type: 'pane', paneId })

export function edgeDirection(edge: LayoutEdge): PersistedLayoutSplit['direction'] {
  return edge === 'left' || edge === 'right' ? 'row' : 'column'
}

/** Depth-first, left to right and top to bottom. */
export function paneOrder(tree: PersistedLayoutNode): string[] {
  return tree.type === 'pane' ? [tree.paneId] : tree.children.flatMap(paneOrder)
}

function splitIds(tree: PersistedLayoutNode): string[] {
  return tree.type === 'pane' ? [] : [tree.id, ...tree.children.flatMap(splitIds)]
}

/** Deterministic, so a hover preview and the applied drop build the same tree. */
function uniqueSplitId(tree: PersistedLayoutNode, base: string): string {
  const used = new Set(splitIds(tree))
  let id = base
  for (let index = 2; used.has(id); index++) id = `${base}-${index}`
  return id
}

function evenSizes(count: number): number[] {
  return Array.from({ length: count }, () => 100 / count)
}

function cleanSizes(sizes: number[], count: number): number[] {
  if (sizes.length !== count || sizes.some((size) => !Number.isFinite(size) || size <= 0))
    return evenSizes(count)
  const total = sizes.reduce((sum, size) => sum + size, 0)
  return sizes.map((size) => (size / total) * 100)
}

/** One-child splits collapse, same-direction nesting flattens, and sizes total 100. */
export function normalizeTree(tree: PersistedLayoutNode): PersistedLayoutNode {
  if (tree.type === 'pane') return tree
  const own = cleanSizes(tree.sizes, tree.children.length)
  const children: PersistedLayoutNode[] = []
  const sizes: number[] = []
  tree.children.forEach((original, index) => {
    const child = normalizeTree(original)
    if (child.type === 'split' && child.direction === tree.direction) {
      child.children.forEach((nested, nestedIndex) => {
        children.push(nested)
        sizes.push((own[index] * child.sizes[nestedIndex]) / 100)
      })
    } else {
      children.push(child)
      sizes.push(own[index])
    }
  })
  if (!children.length) return tree
  if (children.length === 1) return children[0]
  return { ...tree, children, sizes: cleanSizes(sizes, children.length) }
}

/** Six presets stay as shortcuts that build a tree from the current pane order. */
export function presetTree(
  preset: LayoutPreset,
  paneIds: string[],
  sizes: Record<string, number[]> = {}
): PersistedLayoutNode {
  const ids = paneIds.filter((id, index) => paneIds.indexOf(id) === index)
  const base = ids[0] ?? 'pane'
  const line = (
    direction: PersistedLayoutSplit['direction'],
    members: string[],
    id: string,
    key: string
  ): PersistedLayoutNode =>
    members.length === 1
      ? leaf(members[0])
      : {
          type: 'split',
          id,
          direction,
          sizes: cleanSizes(sizes[key] ?? [], members.length),
          children: members.map(leaf)
        }
  if (preset === 'single' || ids.length < 2) return leaf(base)
  if (preset === 'grid-2x2' && ids.length === 4)
    return {
      type: 'split',
      id: `split-${base}`,
      direction: 'column',
      sizes: cleanSizes(sizes['grid-2x2'] ?? [], 2),
      children: [
        line('row', ids.slice(0, 2), `split-${base}-row-0`, 'grid-2x2-row-0'),
        line('row', ids.slice(2, 4), `split-${base}-row-1`, 'grid-2x2-row-1')
      ]
    }
  return line(preset.startsWith('rows') ? 'column' : 'row', ids, `split-${base}`, preset)
}

export function presetPaneCount(preset: LayoutPreset): number {
  return preset === 'single' ? 1 : preset === 'grid-2x2' ? 4 : preset.endsWith('-3') ? 3 : 2
}

/** The preset name when the tree has a preset's shape, otherwise null. */
export function matchPreset(tree: PersistedLayoutNode): LayoutPreset | null {
  if (tree.type === 'pane') return 'single'
  const leaves = tree.children.every((child) => child.type === 'pane')
  if (leaves && (tree.children.length === 2 || tree.children.length === 3))
    return `${tree.direction === 'row' ? 'columns' : 'rows'}-${tree.children.length as 2 | 3}`
  if (
    tree.direction === 'column' &&
    tree.children.length === 2 &&
    tree.children.every(
      (child) =>
        child.type === 'split' &&
        child.direction === 'row' &&
        child.children.length === 2 &&
        child.children.every((nested) => nested.type === 'pane')
    )
  )
    return 'grid-2x2'
  return null
}

function replaceNode(
  tree: PersistedLayoutNode,
  match: (node: PersistedLayoutNode) => boolean,
  update: (node: PersistedLayoutNode) => PersistedLayoutNode
): PersistedLayoutNode {
  if (match(tree)) return update(tree)
  if (tree.type === 'pane') return tree
  return { ...tree, children: tree.children.map((child) => replaceNode(child, match, update)) }
}

/** Put a new leaf beside the target; the target's share is halved between them. */
export function insertPane(
  tree: PersistedLayoutNode,
  targetId: string,
  edge: LayoutEdge,
  newId: string
): PersistedLayoutNode {
  if (!paneOrder(tree).includes(targetId) || paneOrder(tree).includes(newId)) return tree
  const direction = edgeDirection(edge)
  const before = edge === 'left' || edge === 'top'
  const isTarget = (node: PersistedLayoutNode): boolean =>
    node.type === 'pane' && node.paneId === targetId
  const parentOf = (node: PersistedLayoutNode): PersistedLayoutSplit | null => {
    if (node.type === 'pane') return null
    if (node.children.some(isTarget)) return node
    for (const child of node.children) {
      const found = parentOf(child)
      if (found) return found
    }
    return null
  }
  const parent = parentOf(tree)
  if (parent && parent.direction === direction) {
    return normalizeTree(
      replaceNode(
        tree,
        (node) => node === parent,
        () => {
          const index = parent.children.findIndex(isTarget)
          const half = parent.sizes[index] / 2
          const children = [...parent.children]
          const sizes = [...parent.sizes]
          children.splice(before ? index : index + 1, 0, leaf(newId))
          sizes.splice(index, 1, half, half)
          return { ...parent, children, sizes }
        }
      )
    )
  }
  const id = uniqueSplitId(tree, `split-${newId}`)
  return normalizeTree(
    replaceNode(tree, isTarget, (node) => ({
      type: 'split',
      id,
      direction,
      sizes: [50, 50],
      children: before ? [leaf(newId), node] : [node, leaf(newId)]
    }))
  )
}

/** Remove a leaf; its share goes to the neighbour before it (or after it when first). */
export function removePane(tree: PersistedLayoutNode, paneId: string): PersistedLayoutNode | null {
  if (tree.type === 'pane') return tree.paneId === paneId ? null : tree
  const index = tree.children.findIndex((child) => child.type === 'pane' && child.paneId === paneId)
  if (index >= 0) {
    const children = tree.children.filter((_, position) => position !== index)
    const sizes = tree.sizes.filter((_, position) => position !== index)
    if (!children.length) return null
    const neighbour = Math.max(0, index - 1)
    sizes[neighbour] += tree.sizes[index] ?? 0
    return normalizeTree({ ...tree, children, sizes })
  }
  const children = tree.children.map((child) => removePane(child, paneId))
  const kept = children.flatMap((child, position) => (child ? [[child, position] as const] : []))
  return normalizeTree({
    ...tree,
    children: kept.map(([child]) => child),
    sizes: kept.map(([, position]) => tree.sizes[position])
  })
}

/**
 * Split one pane into a preset shape in place: the pane keeps the first slot and
 * the new IDs fill the rest. Only that pane's share is divided; other panes keep
 * their sizes. Returns the tree unchanged when the result would exceed the cap.
 */
export function splitPaneInto(
  tree: PersistedLayoutNode,
  paneId: string,
  preset: Exclude<LayoutPreset, 'single'>,
  newIds: string[]
): PersistedLayoutNode {
  const order = paneOrder(tree)
  const added = presetPaneCount(preset) - 1
  if (!order.includes(paneId) || newIds.length !== added) return tree
  if (newIds.some((id) => order.includes(id)) || new Set(newIds).size !== added) return tree
  if (order.length + added > MAX_SPLIT_PANES) return tree
  const base = uniqueSplitId(tree, `split-${newIds[0]}`)
  const local = presetTree(preset, [paneId, ...newIds])
  // presetTree names splits after its first pane; rename them so IDs stay unique.
  const rename = (node: PersistedLayoutNode, index: { value: number }): PersistedLayoutNode =>
    node.type === 'pane'
      ? node
      : {
          ...node,
          id: index.value++ === 0 ? base : `${base}-${index.value - 1}`,
          children: node.children.map((child) => rename(child, index))
        }
  const subtree = rename(local, { value: 0 })
  return normalizeTree(
    replaceNode(
      tree,
      (node) => node.type === 'pane' && node.paneId === paneId,
      () => subtree
    )
  )
}

/** Remove then insert. The pane ID is unchanged, so its preview runtime survives. */
export function movePane(
  tree: PersistedLayoutNode,
  paneId: string,
  targetId: string,
  edge: LayoutEdge
): PersistedLayoutNode {
  if (paneId === targetId) return tree
  const without = removePane(tree, paneId)
  if (!without || !paneOrder(without).includes(targetId)) return tree
  return insertPane(without, targetId, edge, paneId)
}

export function swapPanes(tree: PersistedLayoutNode, a: string, b: string): PersistedLayoutNode {
  if (tree.type === 'pane') return tree.paneId === a ? leaf(b) : tree.paneId === b ? leaf(a) : tree
  return { ...tree, children: tree.children.map((child) => swapPanes(child, a, b)) }
}

export function setSizes(
  tree: PersistedLayoutNode,
  splitId: string,
  sizes: number[]
): PersistedLayoutNode {
  let changed = false
  const next = replaceNode(
    tree,
    (node) => node.type === 'split' && node.id === splitId,
    (node) => {
      if (node.type !== 'split' || sizes.length !== node.children.length) return node
      if (sizes.some((size) => !Number.isFinite(size) || size <= 0)) return node
      const clean = cleanSizes(sizes, sizes.length)
      if (clean.every((size, index) => Math.abs(size - node.sizes[index]) < 0.01)) return node
      changed = true
      return { ...node, sizes: clean }
    }
  )
  return changed ? next : tree
}

/** Directions and leaf order only; IDs and sizes do not change what the user sees. */
export function treeShape(tree: PersistedLayoutNode): string {
  return tree.type === 'pane'
    ? tree.paneId
    : `${tree.direction}(${tree.children.map(treeShape).join(',')})`
}

/** A tree is usable when its leaves are exactly these panes and every split is well formed. */
export function isValidTree(tree: PersistedLayoutNode, paneIds: string[]): boolean {
  const leaves = paneOrder(tree)
  const wellFormed = (node: PersistedLayoutNode): boolean =>
    node.type === 'pane' ||
    (node.children.length >= 2 &&
      node.sizes.length === node.children.length &&
      node.children.every(wellFormed))
  return (
    leaves.length === paneIds.length &&
    new Set(leaves).size === leaves.length &&
    leaves.every((id) => paneIds.includes(id)) &&
    new Set(splitIds(tree)).size === splitIds(tree).length &&
    wellFormed(tree)
  )
}

/** An even row of panes, used when a stored tree cannot be trusted. */
export function rowTree(paneIds: string[]): PersistedLayoutNode {
  return presetTree(paneIds.length === 3 ? 'columns-3' : 'columns-2', paneIds)
}

/** Make the tree's leaves match the panes: drop missing leaves, append new ones on the right. */
export function reconcileTree(
  tree: PersistedLayoutNode | undefined,
  paneIds: string[]
): PersistedLayoutNode {
  if (!paneIds.length) return tree ?? leaf('pane')
  if (!tree) return paneIds.length === 1 ? leaf(paneIds[0]) : rowTree(paneIds)
  const leaves = paneOrder(tree)
  if (leaves.length === paneIds.length && leaves.every((id) => paneIds.includes(id))) {
    return isValidTree(tree, paneIds) ? tree : rowTree(paneIds)
  }
  let next: PersistedLayoutNode | null = tree
  const seen = new Set<string>()
  for (const id of leaves) {
    if (!next) break
    if (!paneIds.includes(id) || seen.has(id)) next = removePane(next, id)
    seen.add(id)
  }
  if (!next) return paneIds.length === 1 ? leaf(paneIds[0]) : rowTree(paneIds)
  for (const id of paneIds) {
    if (paneOrder(next).includes(id)) continue
    // A pane added without a position joins the right end of the whole view.
    const count = next.type === 'split' && next.direction === 'row' ? next.children.length : 1
    next = normalizeTree({
      type: 'split',
      id: uniqueSplitId(next, `split-${id}`),
      direction: 'row',
      sizes: [count, 1],
      children: [next, leaf(id)]
    })
  }
  return isValidTree(next, paneIds) ? next : rowTree(paneIds)
}

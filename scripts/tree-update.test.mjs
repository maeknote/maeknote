// Patched react-arborist TreeApi.update (patches/react-arborist+3.4.3.patch).
//
// Geometry and callback changes must keep NodeApi identity and skip rebuilds,
// while data, accessor, drag policy, open state, and search changes must be
// reflected. Runs against both the CJS build (dist/main, used by Node tools)
// and the ESM build (dist/module, bundled into the app).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)

function loadCjs() {
  const base = 'react-arborist/dist/main'
  return {
    TreeApi: require(`${base}/interfaces/tree-api.js`).TreeApi,
    rootReducer: require(`${base}/state/root-reducer.js`).rootReducer,
    initialState: require(`${base}/state/initial.js`).initialState,
    computeDrop: require(`${base}/dnd/compute-drop.js`).computeDrop,
    createStore: require('redux').createStore
  }
}

async function loadEsm() {
  const result = await build({
    stdin: {
      contents: `
        export { TreeApi } from 'react-arborist/dist/module/interfaces/tree-api.js'
        export { rootReducer } from 'react-arborist/dist/module/state/root-reducer.js'
        export { initialState } from 'react-arborist/dist/module/state/initial.js'
        export { computeDrop } from 'react-arborist/dist/module/dnd/compute-drop.js'
        export { createStore } from 'redux'
      `,
      resolveDir: process.cwd()
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    external: ['react', 'react-dom', 'react-dnd', 'react-dnd-html5-backend', 'react-window'],
    logLevel: 'silent'
  })
  // Written inside the repo so the externals resolve from node_modules.
  const dir = join(process.cwd(), 'node_modules/.cache/tree-update-test')
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'tree-api.mjs')
  await writeFile(file, result.outputFiles[0].text)
  return import(pathToFileURL(file).href)
}

function sampleData() {
  return [
    {
      id: '/w/a',
      name: 'a',
      isDir: true,
      children: [
        { id: '/w/a/one.md', name: 'one.md', isDir: false },
        { id: '/w/a/two.md', name: 'two.md', isDir: false }
      ]
    },
    { id: '/w/b', name: 'b', isDir: true, children: [] },
    { id: '/w/readme.md', name: 'readme.md', isDir: false }
  ]
}

function createTree(lib, overrides = {}) {
  const props = {
    data: sampleData(),
    idAccessor: 'id',
    openByDefault: false,
    width: 300,
    height: 500,
    rowHeight: 28,
    indent: 12,
    disableDrag: () => false,
    onSelect: () => {},
    ...overrides
  }
  const store = lib.createStore(lib.rootReducer, lib.initialState(props))
  const tree = new lib.TreeApi(store, props, { current: null }, { current: null })
  // Mirrors the TreeProvider: update() runs whenever props or open state change.
  const rerender = (next) => tree.update(next)
  return { tree, props, store, rerender }
}

const libraries = [
  ['cjs', async () => loadCjs()],
  ['esm', loadEsm]
]

for (const [label, load] of libraries) {
  test(`${label}: geometry and callback changes keep nodes and skip rebuilds`, async () => {
    const lib = await load()
    globalThis.__MAEK_TREE_STATS__ = { root: 0, list: 0, update: 0 }
    const { tree, props, rerender } = createTree(lib)
    const root = tree.root
    const nodeA = tree.get('/w/a')

    let props2 = { ...props, width: 420, height: 610 }
    assert.equal(rerender(props2), false, 'width/height-only update needs no row re-render')
    assert.equal(tree.width, 420)
    assert.equal(tree.height, 610)

    const onSelect = []
    props2 = {
      ...props2,
      rowHeight: 30,
      onSelect: (nodes) => onSelect.push(nodes.map((n) => n.id))
    }
    assert.equal(rerender(props2), true, 'row-visible prop change signals rows')
    assert.equal(tree.rowHeight, 30)

    assert.equal(tree.root, root, 'root identity kept')
    assert.equal(tree.get('/w/a'), nodeA, 'node identity kept')
    assert.equal(nodeA.rowIndex, 0, 'row assignment kept')
    assert.deepEqual(globalThis.__MAEK_TREE_STATS__, { root: 0, list: 0, update: 2 })

    tree.select('/w/readme.md')
    assert.deepEqual(onSelect.at(-1), ['/w/readme.md'], 'latest onSelect is used')
    delete globalThis.__MAEK_TREE_STATS__
  })

  test(`${label}: data changes rebuild nodes`, async () => {
    const lib = await load()
    const { tree, props, rerender } = createTree(lib)
    const oldRoot = tree.root
    const data = sampleData()
    data[2] = { id: '/w/renamed.md', name: 'renamed.md', isDir: false }
    data.push({ id: '/w/added.md', name: 'added.md', isDir: false })
    data.splice(1, 1) // delete /w/b
    rerender({ ...props, data })
    assert.notEqual(tree.root, oldRoot)
    assert.equal(tree.get('/w/readme.md'), null)
    assert.equal(tree.get('/w/b'), null)
    assert.equal(tree.get('/w/renamed.md')?.data.name, 'renamed.md')
    assert.equal(tree.get('/w/added.md')?.rowIndex, 2)
  })

  test(`${label}: drag policy and accessor changes rebuild nodes`, async () => {
    const lib = await load()
    const { tree, props, rerender } = createTree(lib)
    assert.equal(tree.get('/w/readme.md').isDraggable, true)
    const next = { ...props, disableDrag: (data) => data.name === 'readme.md' }
    rerender(next)
    assert.equal(tree.get('/w/readme.md').isDraggable, false)
    assert.equal(tree.get('/w/a').isDraggable, true)

    const renamedChildren = sampleData().map((item) => ({
      ...item,
      kids: item.children,
      children: undefined
    }))
    rerender({ ...next, data: renamedChildren, childrenAccessor: 'kids' })
    tree.open('/w/a')
    rerender({ ...next, data: renamedChildren, childrenAccessor: 'kids' })
    assert.equal(tree.get('/w/a/one.md')?.level, 1)
  })

  test(`${label}: open state and search update the visible list only`, async () => {
    const lib = await load()
    globalThis.__MAEK_TREE_STATS__ = { root: 0, list: 0, update: 0 }
    const { tree, props, rerender } = createTree(lib)
    const root = tree.root
    assert.equal(tree.visibleNodes.length, 3)

    tree.open('/w/a')
    rerender(props)
    assert.equal(tree.visibleNodes.length, 5)
    assert.equal(tree.get('/w/a/two.md')?.rowIndex, 2)
    assert.equal(tree.get('/w/b')?.rowIndex, 3)

    rerender({ ...props, searchTerm: 'two' })
    assert.deepEqual(
      tree.visibleNodes.map((node) => node.id),
      ['/w/a', '/w/a/two.md']
    )
    rerender({ ...props, searchTerm: '' })
    assert.equal(tree.visibleNodes.length, 5)

    rerender({ ...props, openByDefault: true })
    assert.equal(tree.visibleNodes.length, 5, 'explicit open state still applies')
    assert.equal(tree.root, root, 'visibility changes keep nodes')
    assert.equal(globalThis.__MAEK_TREE_STATS__.root, 0)
    assert.equal(globalThis.__MAEK_TREE_STATS__.list, 4)
    delete globalThis.__MAEK_TREE_STATS__
  })

  test(`${label}: drop policy and move handler read the latest props`, async () => {
    const lib = await load()
    const { tree, props, rerender, store } = createTree(lib)
    tree.open('/w/a')
    rerender(props)
    store.dispatch({ type: 'DND_DRAG_START', id: '/w/readme.md', dragIds: ['/w/readme.md'] })
    store.dispatch({ type: 'DND_HOVERING', parentId: '/w/a', index: null })
    rerender({ ...props, width: 500, disableDrop: () => true })
    assert.equal(tree.canDrop(), false)
    rerender({ ...props, width: 520, disableDrop: () => false })
    assert.equal(tree.canDrop(), true)
  })

  test(`${label}: folder-only drop targeting is preserved`, async () => {
    const lib = await load()
    const { tree, props, rerender } = createTree(lib)
    tree.open('/w/a')
    rerender(props)
    const file = tree.get('/w/a/one.md')
    const element = { getBoundingClientRect: () => ({ x: 0, y: 28, width: 300, height: 28 }) }
    const result = lib.computeDrop({
      element,
      offset: { x: 40, y: 40 },
      indent: 12,
      node: file,
      prevNode: tree.get('/w/a'),
      nextNode: tree.get('/w/a/two.md')
    })
    assert.equal(result.drop.parentId, '/w/a')
    assert.equal(result.cursor.type, 'highlight')
  })
}

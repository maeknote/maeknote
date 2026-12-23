import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { build } from 'esbuild'

const entryPoints = [
  'src/main/index.ts',
  'src/main/workers/fileWatcherWorker.ts',
  'src/main/workers/xlsxPreviewWorker.ts',
  'src/preload/index.ts',
  'src/renderer/main.tsx',
  'src/slides-kit/index.ts'
]

/** Which file imports which, as the bundler sees it: type-only and lazy imports do not count. */
async function importGraph() {
  const asset = /\?|\.(css|svg|png|woff2|md)$/
  const { metafile } = await build({
    entryPoints,
    bundle: true,
    write: false,
    metafile: true,
    outdir: 'unused',
    platform: 'node',
    format: 'esm',
    packages: 'external',
    alias: { '@renderer': resolve('src/renderer'), '@shared': resolve('src/shared') },
    logLevel: 'silent',
    plugins: [
      {
        name: 'skip-assets',
        setup: (b) => b.onResolve({ filter: asset }, ({ path }) => ({ path, external: true }))
      }
    ]
  })
  return new Map(
    Object.entries(metafile.inputs).map(([file, { imports }]) => [
      file,
      imports.filter((i) => !i.external && i.kind !== 'dynamic-import').map((i) => i.path)
    ])
  )
}

/** The first path that leads back to where it started, or null. */
function findCycle(graph) {
  const finished = new Set()
  const path = []
  const visit = (file) => {
    if (finished.has(file)) return null
    if (path.includes(file)) return [...path.slice(path.indexOf(file)), file]
    path.push(file)
    for (const next of graph.get(file) ?? []) {
      const cycle = visit(next)
      if (cycle) return cycle
    }
    path.pop()
    finished.add(file)
    return null
  }
  for (const file of graph.keys()) {
    const cycle = visit(file)
    if (cycle) return cycle
  }
  return null
}

test('finds a cycle', () => {
  const graph = new Map([
    ['a', ['b']],
    ['b', ['c']],
    ['c', ['b']]
  ])
  assert.deepEqual(findCycle(graph), ['b', 'c', 'b'])
  assert.equal(
    findCycle(
      new Map([
        ['a', ['b']],
        ['b', []]
      ])
    ),
    null
  )
})

test('no source file imports itself through others', async () => {
  const graph = await importGraph()
  assert.ok(graph.size > 400, `only ${graph.size} files were checked`)
  const cycle = findCycle(graph)
  assert.equal(cycle, null, cycle?.join('\n  imports '))
})

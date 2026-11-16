// Warm filesystem cache measurements; isolated temporary workspaces and SQLite.
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { mkdtemp, mkdir, writeFile, rm, cp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { performance, monitorEventLoopDelay } from 'node:perf_hooks'
import { spawnSync, execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const Module = require('node:module')
const modules = ['databaseDb', 'databaseSync', 'workspaceDatabase']
const { applySort } = await import('./lib/loadTs.mjs').then(({ loadTs }) =>
  loadTs('src/renderer/features/database/utils/rowSort.ts')
)
const { applyFilter } = await import('./lib/loadTs.mjs').then(({ loadTs }) =>
  loadTs('src/renderer/features/database/utils/filterEvaluator.ts')
)
const built = await build({
  stdin: {
    contents:
      modules
        .map((name) => `export * from "${resolve('src/main/maek', name + '.ts')}"`)
        .join('\n') + `\nexport * from "${resolve('src/main/fs/markdownWalk.ts')}"`,
    resolveDir: process.cwd()
  },
  plugins: process.argv.includes('--baseline')
    ? [
        {
          name: 'baseline-sync',
          setup(build) {
            build.onLoad({ filter: /maek\/databaseSync\.ts$/ }, () => {
              const original = execFileSync(
                'git',
                ['show', 'ffb12d067c464783588eb6e9ec6eb37aa665fc5e:src/main/maek/databaseSync.ts'],
                { encoding: 'utf8' }
              )
              return {
                contents:
                  original
                    .replace(
                      'isSkippedNotePath, listWorkspaceMarkdown',
                      'isSkippedNotePath, listWorkspaceMarkdown, UNLIMITED_SCAN'
                    )
                    .replace(
                      'await listWorkspaceMarkdown(workspacePath)',
                      "await listWorkspaceMarkdown(workspacePath, '', UNLIMITED_SCAN)"
                    ) + '\nexport const databaseSyncMetrics = fileSnapshots.metrics\n',
                loader: 'ts'
              }
            })
          }
        }
      ]
    : [],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  packages: 'external',
  write: false
})
const mod = new Module(resolve('.all-notes-bench.cjs'))
mod.filename = resolve('.all-notes-bench.cjs')
mod.paths = Module._nodeModulePaths(process.cwd())
mod._compile(built.outputFiles[0].text, mod.filename)
const api = mod.exports
const arg = (name) => process.argv[process.argv.indexOf(name) + 1]
const timed = async (fn) => {
  const start = performance.now()
  const value = await fn()
  return [performance.now() - start, value]
}
if (process.argv.includes('--restart')) {
  const root = arg('--restart')
  const db = await api.getDatabaseDb(root)
  const meta = api.getAllDatabases(db)[0]
  const [ms, rows] = await timed(() => api.syncDatabaseFromDisk(db, root, meta))
  console.log(JSON.stringify({ ms, count: rows.length, reads: api.databaseSyncMetrics.reads }))
  api.closeDatabaseDb(root)
} else {
  const sizes = process.argv.includes('--workspace')
    ? [0]
    : process.argv.includes('--sizes')
      ? arg('--sizes').split(',').map(Number)
      : process.argv.includes('--full')
        ? [2000, 20000, 50000, 100000]
        : [2000]
  const runs = process.argv.includes('--runs')
    ? Number(arg('--runs'))
    : process.argv.includes('--full')
      ? 3
      : 1
  const results = []
  const temporary = await mkdtemp(join(tmpdir(), 'maek-notes-bench-'))
  try {
    for (let count of sizes) {
      let root = join(temporary, String(count))
      if (process.argv.includes('--workspace')) {
        execFileSync('cp', ['-cR', arg('--workspace'), root])
        count = (await api.listWorkspaceMarkdown(root, '', api.UNLIMITED_SCAN)).length
        sizes[0] = count
      } else await mkdir(root)
      for (let offset = 0; !process.argv.includes('--workspace') && offset < count; offset += 200) {
        const folder = join(root, 'notes', String(Math.floor(offset / 10000)), String(offset))
        await mkdir(folder, { recursive: true })
        await Promise.all(
          Array.from({ length: Math.min(200, count - offset) }, async (_, j) => {
            const i = offset + j
            const values = Array.from({ length: 3 + (i % 13) }, (_, k) => {
              const value = [`text-${i}`, i, '2026-11-16', '[work, personal]', 'true'][k % 5]
              return `key${(i + k) % 52}: ${value}`
            }).join('\n')
            await writeFile(
              join(folder, i + '.md'),
              (i % 5 < 3 ? `---\n${values}\n---\n` : '') + 'body '.repeat(205 + (i % 1434))
            )
            if (i % 2 === 0) await writeFile(join(folder, i + '.txt'), 'attachment')
          })
        )
      }
      const template = root
      for (let run = 0; run < runs; run++) {
        root = template + '-run-' + run
        if (process.platform === 'darwin') execFileSync('cp', ['-cR', template, root])
        else await cp(template, root, { recursive: true })
        await rm(join(root, '.maek'), { recursive: true, force: true })
        const db = await api.getDatabaseDb(root)
        const meta = api.createDatabaseRecord(db, { folderPath: '', name: 'All notes' })
        const [walk, paths] = await timed(() =>
          api.listWorkspaceMarkdown(root, '', api.UNLIMITED_SCAN)
        )
        assert.equal(paths.length, count)
        const lag = monitorEventLoopDelay({ resolution: 10 })
        lag.enable()
        let peakRss = 0,
          peakHeap = 0
        const sample = setInterval(() => {
          const m = process.memoryUsage()
          peakRss = Math.max(peakRss, m.rss)
          peakHeap = Math.max(peakHeap, m.heapUsed)
        }, 10)
        const readsBefore = api.databaseSyncMetrics.reads
        const [first, rows] = await timed(() => api.syncDatabaseFromDisk(db, root, meta))
        clearInterval(sample)
        lag.disable()
        assert.equal(rows.length, count)
        assert.equal(api.databaseSyncMetrics.reads - readsBefore, count)
        const [repeat] = await timed(() => api.syncDatabaseFromDisk(db, root, meta))
        const [infer] = await timed(() => api.inferWorkspaceColumns(rows, []))
        const columns = [
          { id: 'text', name: 'key0', type: 'text', order: 0 },
          { id: 'date', name: 'key2', type: 'date', order: 1 }
        ]
        const [sortFilter] = await timed(() =>
          applySort(
            applyFilter(rows, columns, {
              combinator: 'and',
              conditions: [{ columnId: 'text', operator: 'text-contains', value: 'text' }]
            }),
            columns,
            [{ columnId: 'date', direction: 'asc' }]
          )
        )
        api.closeDatabaseDb(root)
        const child = spawnSync(
          process.execPath,
          [
            import.meta.filename,
            '--restart',
            root,
            ...(process.argv.includes('--baseline') ? ['--baseline'] : [])
          ],
          {
            encoding: 'utf8',
            env: process.env
          }
        )
        if (child.status !== 0) throw new Error(child.stderr)
        const restart = JSON.parse(child.stdout.trim())
        assert.equal(restart.count, count)
        assert.equal(restart.reads, process.argv.includes('--baseline') ? count : 0)
        const result = {
          count,
          run,
          walk,
          first,
          repeat,
          restart: restart.ms,
          lag: lag.max / 1e6,
          peakRssMB: peakRss / 1e6,
          peakHeapMB: peakHeap / 1e6,
          payloadMB: Buffer.byteLength(JSON.stringify(rows)) / 1e6,
          infer,
          sortFilter
        }
        results.push(result)
        console.log(JSON.stringify(result))
      }
    }
    for (const count of sizes)
      for (const measure of Object.keys(results[0]).filter((k) => !['count', 'run'].includes(k))) {
        const values = results
          .filter((r) => r.count === count)
          .map((r) => r[measure])
          .sort((a, b) => a - b)
        console.log(
          `${count} ${measure}: ${values[0].toFixed(2)} / ${values[Math.floor(values.length / 2)].toFixed(2)} / ${values.at(-1).toFixed(2)} (min/median/max)`
        )
      }
    if (process.argv.includes('--json'))
      await writeFile(
        arg('--json'),
        JSON.stringify({ cache: 'warm filesystem cache', results }, null, 2)
      )
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}

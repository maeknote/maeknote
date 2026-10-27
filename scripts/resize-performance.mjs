#!/usr/bin/env node
// Reproducible resize and preview-memory measurements (plan:
// docs/exec-plans/active/resize-and-memory-performance.md, stage 0).
//
// Builds the app into node_modules/.cache, generates synthetic workspaces in a
// temp folder, and launches Electron with an isolated profile per run. Dev runs
// load the renderer from a private Vite server (own cache, HMR off); prod runs
// load the built files. Each configuration gets one warmup plus N timed runs,
// and an optional separate React-instrumented run.
//
// Usage:
//   node scripts/resize-performance.mjs [--modes dev,prod] [--files 3000]
//     [--document 000-short.md] [--scenarios viewport,pointer,handler]
//     [--runs 5] [--react-counts] [--cpu-profile] [--split] [--label name]
//
// Output: <out>/<label>/{meta.json, runs/*.json, summary.json}

import { spawn, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createServer as createNetServer } from 'node:net'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { cpus, tmpdir, totalmem, release, platform, arch } from 'node:os'
import { join, resolve } from 'node:path'
import { ensureWorkspace, FIXTURE_FILES } from './lib/perfFixtures.mjs'

const root = process.cwd()
const args = process.argv.slice(2)
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`)
  if (index === -1) return fallback
  const value = args[index + 1]
  return value === undefined || value.startsWith('--') ? true : value
}
const list = (value) => String(value).split(',').filter(Boolean)

const options = {
  modes: list(option('modes', 'dev,prod')),
  files: Number(option('files', 3000)),
  document: String(option('document', FIXTURE_FILES.short)),
  companionDocument: String(option('companion', FIXTURE_FILES.second)),
  scenarios: list(option('scenarios', 'viewport,pointer,handler')),
  runs: Number(option('runs', 5)),
  warmup: Number(option('warmup', 1)),
  reactCounts: Boolean(option('react-counts', false)),
  cpuProfile: Boolean(option('cpu-profile', false)),
  trace: Boolean(option('trace', false)),
  split: Boolean(option('split', false)),
  roundTrips: Number(option('round-trips', 20)),
  idleMs: Number(option('idle-ms', 300000)),
  cycleDocuments: list(
    option(
      'cycle',
      [
        FIXTURE_FILES.pdf100,
        FIXTURE_FILES.image,
        FIXTURE_FILES.docx,
        FIXTURE_FILES.xlsx,
        FIXTURE_FILES.pptx
      ].join(',')
    )
  ),
  extraTabs: list(option('tabs', '')),
  label: String(option('label', new Date().toISOString().replaceAll(':', '-').slice(0, 19))),
  out: resolve(String(option('out', join(root, 'node_modules/.cache/resize-performance/results')))),
  fixtures: resolve(String(option('fixtures', join(tmpdir(), 'maek-resize-performance-fixtures')))),
  timeoutMs: Number(option('timeout', 240000)),
  deviceScaleFactor: Number(option('device-scale', 0)) || null
}

// Files whose content decides the measured behaviour. A change during the
// measurement window invalidates the affected runs.
const TRACKED_FILES = [
  'src/renderer/context/LayoutContext.tsx',
  'src/renderer/context/index.ts',
  'src/renderer/layouts/MainLayout.tsx',
  'src/renderer/shared/components/SidePanelResizer.tsx',
  'src/renderer/features/explorer/Explorer.tsx',
  'src/renderer/features/explorer/components/FileTree.tsx',
  'src/renderer/features/editor/Editor.tsx',
  'src/renderer/features/editor/components/TabBar.tsx',
  'src/renderer/features/editor/components/HeadingRail.tsx',
  'src/renderer/features/editor/components/table/TableOverlay.tsx',
  'src/renderer/features/editor/extensions/heading/index.ts',
  'src/renderer/features/editor/extensions/heading/sectionRanges.ts',
  'src/renderer/features/editor/components/preview/PreviewPane.tsx',
  'src/renderer/features/editor/components/preview/PdfPreviewPane.tsx',
  'src/renderer/features/editor/components/preview/usePagedPreviewNavigation.ts',
  'src/renderer/features/editor/components/preview/usePreviewSource.ts',
  'patches/react-arborist+3.4.3.patch',
  'package-lock.json'
]

async function hashTracked() {
  const hashes = {}
  for (const file of TRACKED_FILES) {
    const path = join(root, file)
    hashes[file] = existsSync(path)
      ? createHash('sha256')
          .update(await readFile(path))
          .digest('hex')
          .slice(0, 16)
      : null
  }
  return hashes
}

function git(...command) {
  try {
    return execFileSync('git', command, { cwd: root, encoding: 'utf8' }).trim()
  } catch {
    return null
  }
}

async function dependencyVersions() {
  const versions = {}
  for (const name of [
    'electron',
    'react',
    'react-dom',
    'react-arborist',
    'pdfjs-dist',
    'vite',
    'electron-vite'
  ]) {
    try {
      versions[name] = JSON.parse(
        await readFile(join(root, 'node_modules', name, 'package.json'), 'utf8')
      ).version
    } catch {
      versions[name] = null
    }
  }
  return versions
}

function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = createNetServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolvePort(port))
    })
  })
}

async function buildApp(outDir) {
  await rm(outDir, { recursive: true, force: true })
  execFileSync(join(root, 'node_modules/.bin/electron-vite'), ['build', '--outDir', outDir], {
    cwd: root,
    stdio: 'pipe'
  })
}

/** Private Vite dev server for the renderer: own cache dir, no HMR. */
async function startDevServer(cacheDir, onSourceChange) {
  const { createServer } = await import('vite')
  const { default: react } = await import('@vitejs/plugin-react')
  const port = await freePort()
  const server = await createServer({
    configFile: false,
    root: join(root, 'src/renderer'),
    cacheDir,
    clearScreen: false,
    logLevel: 'error',
    resolve: {
      alias: {
        '@renderer': join(root, 'src/renderer'),
        '@shared': join(root, 'src/shared')
      }
    },
    plugins: [react()],
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false }
  })
  server.watcher.on('change', (file) => onSourceChange(file))
  await server.listen()
  return { server, url: `http://127.0.0.1:${port}` }
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

const SUMMARY_KEYS = [
  'firstDocumentMs',
  'heapBeforeUse',
  'objectBytes',
  'wallMs',
  'scriptMs',
  'taskMs',
  'layoutMs',
  'recalcStyleMs',
  'layoutCount',
  'paintedFrames',
  'rafFrames',
  'longTaskCount',
  'longTaskMs',
  'maxLongTaskMs'
]

function summarize(runs) {
  const summary = {}
  const valid = runs.filter((run) => run.valid)
  const names = new Set(valid.flatMap((run) => Object.keys(run.scenarios)))
  for (const name of names) {
    const entries = valid.map((run) => run.scenarios[name]).filter(Boolean)
    summary[name] = { runs: entries.length }
    for (const key of SUMMARY_KEYS) {
      const values = entries.map((entry) => entry[key]).filter((value) => typeof value === 'number')
      if (values.length === 0) continue
      summary[name][key] = {
        median: Number(median(values).toFixed(2)),
        min: Number(Math.min(...values).toFixed(2)),
        max: Number(Math.max(...values).toFixed(2))
      }
    }
    const traces = entries.map((entry) => entry.trace).filter(Boolean)
    if (traces.length) {
      for (const key of ['taskMs', 'longTasks', 'maxTaskMs', 'frames'])
        summary[name][`trace.${key}`] = {
          median: Number(median(traces.map((trace) => trace[key])).toFixed(1))
        }
    }
    const trees = entries.map((entry) => entry.tree).filter(Boolean)
    if (trees.length) {
      summary[name].treeRootRebuilds = { median: median(trees.map((tree) => tree.root ?? 0)) }
      summary[name].treeListRebuilds = { median: median(trees.map((tree) => tree.list ?? 0)) }
    }
  }
  return summary
}

async function runOnce({
  mode,
  buildDir,
  devUrl,
  workspace,
  runDir,
  index,
  reactCounts,
  sourceEvents
}) {
  const profileDir = await mkdtemp(join(tmpdir(), 'maek-perf-profile-'))
  await mkdir(join(workspace, '.maek'), { recursive: true })
  const tabs = [
    ...new Set([options.document, options.companionDocument, ...options.extraTabs])
  ].map((name) => ({
    id: join(workspace, name),
    name,
    parentName: workspace.split('/').pop(),
    isEphemeral: false,
    viewKind: name.endsWith('.md') ? 'editor' : 'preview'
  }))
  const session = { version: 5, activeTabId: tabs[0].id, tabs }
  if (options.split) {
    session.editorSplit = {
      layout: 'columns-2',
      activePaneId: 'pane-main',
      panes: [
        { id: 'pane-main', tabIds: [tabs[0].id], activeTabId: tabs[0].id },
        { id: 'pane-2', tabIds: [tabs[1].id], activeTabId: tabs[1].id }
      ]
    }
  }
  await writeFile(join(workspace, '.maek/tabs.json'), JSON.stringify(session))
  await writeFile(
    join(profileDir, 'maeknote-app-config.json'),
    JSON.stringify({
      lastWorkspacePath: workspace,
      hasCompletedInitialWorkspaceSetup: true,
      hasSeenOnboarding: true,
      maekWorkspaces: [{ path: workspace, name: workspace.split('/').pop() }]
    })
  )
  const resultPath = join(runDir, `${mode}-${reactCounts ? 'react' : 'timing'}-${index}.json`)
  const configPath = join(profileDir, 'perf-config.json')
  await writeFile(
    configPath,
    JSON.stringify({
      profileDir,
      resultPath,
      workspace,
      mainEntry: join(buildDir, 'main/index.js'),
      timeoutMs: options.timeoutMs,
      settleMs: 1500,
      window: { width: 1400, height: 900 },
      viewportSteps: 116,
      pointerMoves: 120,
      roundTrips: options.roundTrips,
      idleMs: options.idleMs,
      document: options.document,
      companionDocument: options.companionDocument,
      cycleDocuments: options.cycleDocuments,
      bigImages: FIXTURE_FILES.bigImages,
      csvDocument: FIXTURE_FILES.csv,
      formats: {
        pdf: FIXTURE_FILES.pdf10,
        docx: FIXTURE_FILES.docx,
        xlsx: FIXTURE_FILES.xlsx,
        pptx: FIXTURE_FILES.pptx,
        csv: FIXTURE_FILES.csv,
        broken: FIXTURE_FILES.broken
      },
      scenarios: options.scenarios,
      reactCounts,
      deviceScaleFactor: options.deviceScaleFactor,
      trace: options.trace && !reactCounts,
      cpuProfile: options.cpuProfile && !reactCounts
    })
  )
  const startedAt = Date.now()
  const env = { ...process.env, MAEK_PERF_CONFIG: configPath }
  delete env.ELECTRON_RUN_AS_NODE
  if (mode === 'dev') env.ELECTRON_RENDERER_URL = devUrl
  else delete env.ELECTRON_RENDERER_URL
  const child = spawn(
    join(root, 'node_modules/.bin/electron'),
    [join(root, 'scripts/lib/resizePerfLauncher.cjs')],
    {
      cwd: root,
      env,
      stdio: ['ignore', 'pipe', 'pipe']
    }
  )
  let log = ''
  child.stdout.on('data', (chunk) => (log += chunk))
  child.stderr.on('data', (chunk) => (log += chunk))
  const killTimer = setTimeout(() => child.kill('SIGKILL'), options.timeoutMs + 20000)
  await new Promise((resolveExit) => child.on('exit', resolveExit))
  clearTimeout(killTimer)
  let result
  try {
    result = JSON.parse(await readFile(resultPath, 'utf8'))
  } catch {
    result = {
      valid: false,
      invalidReasons: ['no result written'],
      scenarios: {},
      log: log.slice(-4000)
    }
    await writeFile(resultPath, JSON.stringify(result, null, 2))
  }
  if (!result.valid && !result.log) {
    result.log = log.slice(-4000)
    await writeFile(resultPath, JSON.stringify(result, null, 2))
  }
  const changed = sourceEvents.filter((event) => event.at >= startedAt && event.at <= Date.now())
  if (changed.length) {
    result.valid = false
    result.invalidReasons.push(
      `source changed during run: ${changed.map((event) => event.file).join(', ')}`
    )
    await writeFile(resultPath, JSON.stringify(result, null, 2))
  }
  await rm(profileDir, { recursive: true, force: true })
  return result
}

async function main() {
  const labelDir = join(options.out, options.label)
  const runDir = join(labelDir, 'runs')
  await mkdir(runDir, { recursive: true })
  const cacheRoot = join(root, 'node_modules/.cache/resize-performance')
  const buildDir = join(cacheRoot, `build-${process.pid}`)
  const hashesAtStart = await hashTracked()
  const meta = {
    options,
    revision: git('rev-parse', 'HEAD'),
    dirtyFiles: git('status', '--porcelain')?.split('\n').filter(Boolean) ?? [],
    trackedHashes: hashesAtStart,
    dependencies: await dependencyVersions(),
    machine: {
      cpu: cpus()[0]?.model,
      cores: cpus().length,
      memoryBytes: totalmem(),
      platform: platform(),
      arch: arch(),
      release: release()
    },
    node: process.version,
    startedAt: new Date().toISOString()
  }

  console.log(`[perf] fixtures: ${options.fixtures}`)
  const workspace = await ensureWorkspace(options.fixtures, options.files)
  console.log(`[perf] building app into ${buildDir}`)
  await buildApp(buildDir)

  const sourceEvents = []
  let dev = null
  try {
    if (options.modes.includes('dev')) {
      dev = await startDevServer(join(cacheRoot, `vite-cache-${process.pid}`), (file) =>
        sourceEvents.push({ file, at: Date.now() })
      )
      console.log(`[perf] dev renderer at ${dev.url}`)
    }
    const all = {}
    for (const mode of options.modes) {
      const runs = []
      for (let index = 0; index < options.warmup + options.runs; index += 1) {
        const warm = index < options.warmup
        const result = await runOnce({
          mode,
          buildDir,
          devUrl: dev?.url,
          workspace,
          runDir,
          index,
          reactCounts: false,
          sourceEvents
        })
        console.log(
          `[perf] ${mode} ${warm ? 'warmup' : `run ${index - options.warmup + 1}`}: ${result.valid ? 'valid' : `INVALID (${result.invalidReasons.join('; ')})`}` +
            Object.entries(result.scenarios)
              .map(([name, value]) => ` ${name}=${value.scriptMs?.toFixed(0)}ms`)
              .join('')
        )
        if (result.error) console.log(result.error)
        if (!warm) runs.push(result)
      }
      all[mode] = {
        summary: summarize(runs),
        checks: runs.flatMap((run) => run.checks ?? []).filter((item) => !item.ok),
        environment: runs[0]?.environment
      }
      if (options.reactCounts && mode === 'dev') {
        const instrumented = await runOnce({
          mode,
          buildDir,
          devUrl: dev?.url,
          workspace,
          runDir,
          index: 0,
          reactCounts: true,
          sourceEvents
        })
        all[mode].reactCounts = Object.fromEntries(
          Object.entries(instrumented.scenarios).map(([name, value]) => [
            name,
            { renders: value.renders, tree: value.tree }
          ])
        )
        all[mode].reactCountsValid = instrumented.valid
      }
    }
    const hashesAtEnd = await hashTracked()
    meta.trackedChangedDuringRun = Object.keys(hashesAtEnd).filter(
      (file) => hashesAtEnd[file] !== hashesAtStart[file]
    )
    meta.finishedAt = new Date().toISOString()
    await writeFile(join(labelDir, 'meta.json'), JSON.stringify(meta, null, 2))
    await writeFile(join(labelDir, 'summary.json'), JSON.stringify(all, null, 2))
    for (const [mode, value] of Object.entries(all)) {
      console.log(`\n[perf] ${mode}`)
      for (const [name, scenario] of Object.entries(value.summary)) {
        const cell = (key) =>
          scenario[key]
            ? `${scenario[key].median} (${scenario[key].min}–${scenario[key].max})`
            : '-'
        console.log(
          `  ${name.padEnd(14)} script ${cell('scriptMs')}  task ${cell('taskMs')}  layout ${cell('layoutMs')}  frames ${cell('paintedFrames')}  long ${cell('longTaskCount')}` +
            (scenario.treeRootRebuilds ? `  treeRoot ${scenario.treeRootRebuilds.median}` : '')
        )
      }
      if (value.checks.length) console.log('  failed checks:', JSON.stringify(value.checks))
    }
    if (meta.trackedChangedDuringRun.length)
      console.log('[perf] WARNING tracked files changed:', meta.trackedChangedDuringRun)
    console.log(`\n[perf] results: ${labelDir}`)
  } finally {
    await dev?.server.close()
    await rm(buildDir, { recursive: true, force: true })
  }
}

await main()

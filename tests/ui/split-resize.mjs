#!/usr/bin/env node
// Split and sidebar resize over HTML pages.
//
// Builds the app into node_modules/.cache, writes a workspace whose saved session
// has split views with an HTML page, and runs tests/lib/splitResizeLauncher.cjs
// in Electron with an isolated profile. Input goes through CDP so page frames are
// hit-tested like a real mouse.
//
// Usage: node tests/ui/split-resize.mjs [--build-dir <dir>]
// Reuses the build in --build-dir or MAEK_TEST_BUILD when given.

import { spawn, execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = process.cwd()
const args = process.argv.slice(2)
const givenBuild = args.includes('--build-dir')
  ? resolve(args[args.indexOf('--build-dir') + 1])
  : process.env.MAEK_TEST_BUILD
    ? resolve(process.env.MAEK_TEST_BUILD)
    : null
const buildDir =
  givenBuild ?? join(root, 'node_modules/.cache/split-resize-ui', `build-${process.pid}`)

if (!givenBuild) {
  console.log('Building app...')
  await rm(buildDir, { recursive: true, force: true })
  execFileSync(join(root, 'node_modules/.bin/electron-vite'), ['build', '--outDir', buildDir], {
    cwd: root,
    stdio: 'pipe'
  })
}

const base = await mkdtemp(join(tmpdir(), 'maek-split-resize-'))
const profileDir = join(base, 'profile')
const workspace = join(base, 'Workspace')
await mkdir(profileDir, { recursive: true })
await mkdir(join(workspace, '.maek'), { recursive: true })

const notes = ['A', 'B', 'C', 'D']
for (const name of notes)
  await writeFile(
    join(workspace, `${name}.md`),
    `---\nstatus: active\n---\n\n# Note ${name}\n\n${'Body text. '.repeat(80)}\n`
  )
await writeFile(
  join(workspace, 'page.html'),
  `<!doctype html><meta charset="utf-8"><title>Page</title><body style="margin:0;background:#eef"><h1>HTML page</h1><p>${'Text '.repeat(200)}</p></body>`
)

const fileId = (name) => join(workspace, name.includes('.') ? name : `${name}.md`)
const tab = (name) => ({
  id: fileId(name),
  name: name.includes('.') ? name : `${name}.md`,
  parentName: 'Workspace',
  isEphemeral: false,
  viewKind: name.includes('.') ? 'preview' : 'editor'
})
const pane = (id, name) => ({ id, tabIds: [fileId(name)], activeTabId: fileId(name) })
const split = (id, direction, a, b) => ({
  type: 'split',
  id,
  direction,
  sizes: [50, 50],
  children: [
    { type: 'pane', paneId: a },
    { type: 'pane', paneId: b }
  ]
})
const group = (id, direction, [a, b]) => ({
  id,
  title: id,
  panes: [pane(`${id}-1`, a), pane(`${id}-2`, b)],
  activePaneId: `${id}-1`,
  tree: split(`${id}-split`, direction, `${id}-1`, `${id}-2`)
})

// htmlSide: +1 when the page is after the separator (right or below), -1 when before.
const views = [
  {
    id: 'v-note-html',
    label: 'note | html',
    direction: 'row',
    files: ['A', 'page.html'],
    htmlSide: 1
  },
  {
    id: 'v-html-note',
    label: 'html | note',
    direction: 'row',
    files: ['page.html', 'B'],
    htmlSide: -1
  },
  {
    id: 'v-html-over-note',
    label: 'html / note',
    direction: 'column',
    files: ['page.html', 'C'],
    htmlSide: -1
  },
  { id: 'v-note-note', label: 'note | note', direction: 'row', files: ['C', 'D'], htmlSide: 0 }
].map((view) => ({ ...view, frames: view.files.includes('page.html') ? 1 : 0 }))

await writeFile(
  join(workspace, '.maek/tabs.json'),
  JSON.stringify({
    version: 7,
    tabs: [...notes, 'page.html'].map(tab),
    activeTabId: fileId('A'),
    viewGroups: views.map((view) => group(view.id, view.direction, view.files)),
    activeViewGroupId: views[0].id
  })
)
await writeFile(
  join(profileDir, 'maeknote-app-config.json'),
  JSON.stringify({
    lastWorkspacePath: workspace,
    hasCompletedInitialWorkspaceSetup: true,
    hasSeenOnboarding: true,
    maekWorkspaces: [{ path: workspace, name: 'Workspace' }]
  })
)

const resultPath = join(base, 'result.json')
const configPath = join(base, 'config.json')
await writeFile(
  configPath,
  JSON.stringify({
    profileDir,
    resultPath,
    mainEntry: join(buildDir, 'main/index.js'),
    timeoutMs: 120000,
    views,
    sidebarView: 'v-html-note'
  })
)

const env = { ...process.env, MAEK_SPLIT_RESIZE_CONFIG: configPath }
delete env.ELECTRON_RUN_AS_NODE
delete env.ELECTRON_RENDERER_URL
const child = spawn(
  join(root, 'node_modules/.bin/electron'),
  [join(root, 'tests/lib/splitResizeLauncher.cjs')],
  {
    cwd: root,
    env,
    stdio: ['ignore', 'pipe', 'pipe']
  }
)
let output = ''
child.stdout.on('data', (chunk) => (output += chunk))
child.stderr.on('data', (chunk) => (output += chunk))
const killTimer = setTimeout(() => child.kill('SIGKILL'), 150000)
await new Promise((resolveExit) => child.on('exit', resolveExit))
clearTimeout(killTimer)

let result
try {
  result = JSON.parse(await readFile(resultPath, 'utf8'))
} catch {
  console.error('No result written. Electron output:\n' + output.slice(-4000))
  process.exit(1)
}
await rm(base, { recursive: true, force: true })
if (!givenBuild) await rm(buildDir, { recursive: true, force: true })

for (const { name, pass, detail } of result.checks)
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`)
if (result.error) console.error(`Error: ${result.error}`)
const failed = result.checks.filter((item) => !item.pass).length
if (result.error || failed || !result.checks.length) {
  console.error(`\n${failed} of ${result.checks.length} checks failed`)
  process.exit(1)
}
console.log(`\nAll ${result.checks.length} checks passed`)

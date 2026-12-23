#!/usr/bin/env node
// Large, broken and crashing documents against the real renderer. Runs the regression cases by
// default; pass case names for others, or --all for every diagnostic (some are slow by design).
// All fixtures, profiles, crash dumps and evidence stay in a temporary directory.
import { build } from 'esbuild'
import { spawn, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, writeFile, symlink } from 'node:fs/promises'
import { tmpdir, cpus, loadavg } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const directory = await mkdtemp(join(tmpdir(), 'maek-render-recovery-'))
await symlink(join(root, 'node_modules'), join(directory, 'node_modules'), 'dir')
const bundle = join(directory, 'bundle')
await mkdir(bundle)
await build({
  entryPoints: {
    xlsxSupervisor: join(root, 'src/main/preview/xlsx/supervisor.ts'),
    'workers/xlsxPreviewWorker': join(root, 'src/main/workers/xlsxPreviewWorker.ts')
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outdir: bundle,
  external: ['electron']
})
await build({
  entryPoints: [join(root, 'tests/lib/renderRecoveryProbe.jsx')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'esnext',
  jsx: 'automatic',
  define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"production"' },
  loader: { '.woff': 'file', '.woff2': 'file', '.ttf': 'file', '.png': 'file' },
  outfile: join(bundle, 'renderer.js'),
  alias: { '@renderer': join(root, 'src/renderer'), '@shared': join(root, 'src/shared') }
})
execFileSync(
  join(root, 'node_modules/.bin/tailwindcss'),
  ['-i', join(root, 'src/renderer/shared/design/css/index.css'), '-o', join(bundle, 'design.css')],
  { cwd: root, stdio: 'pipe' }
)
await writeFile(
  join(bundle, 'index.html'),
  '<!doctype html><html><head><link rel="stylesheet" href="design.css"><link rel="stylesheet" href="renderer.css"></head><body style="height:100vh;margin:0"><div id="root" style="height:100%"></div><script type="module" src="renderer.js"></script></body></html>'
)
await writeFile(
  join(bundle, 'preload.cjs'),
  `const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('probeApi',{fixture:()=>ipcRenderer.invoke('probe:fixture'),progress:value=>ipcRenderer.invoke('probe:progress',value),readXlsxPreview:request=>ipcRenderer.invoke('probe:xlsx',request),cancelXlsxPreview:id=>ipcRenderer.invoke('probe:xlsx-cancel',id)});`
)
async function sourceFingerprint() {
  const files = execFileSync('git', ['ls-files', 'src', 'package-lock.json'], {
    cwd: root,
    encoding: 'utf8'
  })
    .trim()
    .split('\n')
    .filter((file) => existsSync(join(root, file)))
    .sort()
  const hash = createHash('sha256')
  for (const file of files) hash.update(file).update(await readFile(join(root, file)))
  return hash.digest('hex')
}
const meta = {
  revision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  sourceHash: await sourceFingerprint(),
  dependencies: Object.fromEntries(
    await Promise.all(
      [
        'electron',
        'react',
        'react-dom',
        'xlsx',
        'prosemirror-tables',
        'prosemirror-markdown',
        'tiptap-markdown'
      ].map(async (name) => [
        name,
        JSON.parse(await readFile(join(root, 'node_modules', name, 'package.json'), 'utf8')).version
      ])
    )
  ),
  cpu: cpus()[0]?.model,
  cores: cpus().length,
  loadavg: loadavg(),
  node: process.version,
  measured:
    'diagnostic; heartbeat gaps include synchronous component work and layout; working set is not unique physical RAM; profiled runs are not used in the repeated timing summary'
}

async function xlsxFixture(rows, columns, sheets = 1, sparse = false) {
  const zip = new JSZip()
  const column = (n) =>
    n < 26
      ? String.fromCharCode(65 + n)
      : String.fromCharCode(64 + Math.floor(n / 26)) + String.fromCharCode(65 + (n % 26))
  const rowXml = (index) =>
    `<row r="${index}">${Array.from({ length: columns }, (_, c) => `<c r="${column(c)}${index}" t="n"><v>${index + c}</v></c>`).join('')}</row>`
  const sheetData = sparse
    ? rowXml(1)
    : Array.from({ length: rows }, (_, i) => rowXml(i + 1)).join('')
  for (let i = 1; i <= sheets; i++)
    zip.file(
      `xl/worksheets/sheet${i}.xml`,
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:${column(columns - 1)}${rows}"/><sheetData>${sheetData}</sheetData></worksheet>`
    )
  zip.file(
    'xl/workbook.xml',
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${Array.from({ length: sheets }, (_, i) => `<sheet name="Sheet${i + 1}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${Array.from({ length: sheets }, (_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`
  )
  zip.file(
    '_rels/.rels',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
  )
  zip.file(
    '[Content_Types].xml',
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${Array.from({ length: sheets }, (_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`
  )
  for (const entry of Object.values(zip.files)) entry.date = new Date('2000-01-01T00:00:00Z')
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

const repeatArgument = process.argv.slice(2).find((value) => value.startsWith('--repeat='))
const repeats = Number(repeatArgument?.split('=')[1] ?? 1)
const profileCpu = process.argv.includes('--cpu-profile')
if (!Number.isInteger(repeats) || repeats < 1 || repeats > 5)
  throw new Error('Repeat count must be between 1 and 5')
const requested = process.argv.slice(2).filter((value) => !value.startsWith('--'))
const regressionCases = [
  'boundary-isolation',
  'images',
  'markdown-blocks-1m',
  'xlsx-interaction',
  'xlsx-broken',
  'app-crash'
]
const wanted = requested.length ? requested : regressionCases
const cases = [
  { name: 'fault-render', scenario: 'fault-render' },
  { name: 'fault-effect', scenario: 'fault-effect' },
  { name: 'boundary-draft', scenario: 'boundary-draft' },
  { name: 'boundary-isolation', scenario: 'boundary-isolation' },
  { name: 'images', scenario: 'images' },
  { name: 'markdown-line-256k', scenario: 'markdown', content: 'a'.repeat(256 * 1024) },
  {
    name: 'markdown-blocks-256k',
    scenario: 'markdown',
    content: 'paragraph text\n\n'.repeat(16384)
  },
  {
    name: 'markdown-edit-256k',
    scenario: 'markdown-edit',
    content: 'paragraph text\n\n'.repeat(16384)
  },
  {
    name: 'markdown-reload-256k',
    scenario: 'markdown-reload',
    content: 'paragraph text\n\n'.repeat(16384)
  },
  { name: 'markdown-blocks-1m', scenario: 'markdown', content: 'paragraph text\n\n'.repeat(65536) },
  {
    name: 'markdown-code-256k',
    scenario: 'markdown',
    content: '```javascript\n' + 'const x = {a: 1};\n'.repeat(14564) + '\n```'
  },
  { name: 'xlsx-dense-parse', scenario: 'xlsx-parse', workbook: [5000, 60] },
  { name: 'xlsx-dense-view', scenario: 'xlsx-view', workbook: [5000, 60] },
  { name: 'xlsx-interaction', scenario: 'xlsx-interaction', workbook: [5000, 60, 2] },
  { name: 'xlsx-many-sheets', scenario: 'xlsx-parse', workbook: [1000, 60, 100, true] },
  { name: 'xlsx-broken', scenario: 'xlsx-view', content: 'PK\x03\x04broken' },
  { name: 'app-crash', scenario: 'app-crash' },
  {
    name: 'app-markdown-blocks-256k',
    scenario: 'app-document',
    content: 'paragraph text\n\n'.repeat(16384)
  },
  { name: 'app-xlsx-dense-view', scenario: 'app-document', workbook: [5000, 60] }
].filter((entry) => process.argv.includes('--all') || wanted.includes(entry.name))
if (!cases.length) throw new Error('No matching diagnostic cases')
await writeFile(
  join(directory, 'meta.json'),
  JSON.stringify({ ...meta, repeats, profileCpu }, null, 2)
)
console.log(`Evidence: ${directory}`)
const summary = []
let appBuild = null
for (let iteration = 0; iteration < repeats; iteration++)
  for (const entry of cases) {
    const profile = join(directory, `${entry.name}-${iteration + 1}`)
    await mkdir(profile)
    const fixture = join(profile, 'fixture')
    const bytes = entry.workbook
      ? await xlsxFixture(...entry.workbook)
      : Buffer.from(entry.content ?? 'Short note')
    await writeFile(fixture, bytes)
    const fixtureInfo = {
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      workbook: entry.workbook ?? null
    }
    const config = {
      scenario: entry.scenario,
      bundle,
      profile,
      fixture,
      fixtureInfo,
      result: join(profile, 'result.json'),
      timeoutMs: 30000,
      profileCpu:
        profileCpu &&
        repeats === 1 &&
        [
          'markdown-blocks-256k',
          'markdown-edit-256k',
          'markdown-reload-256k',
          'xlsx-dense-parse',
          'xlsx-dense-view'
        ].includes(entry.name)
    }
    if (entry.scenario.startsWith('app-')) {
      if (!appBuild) {
        appBuild = process.env.MAEK_TEST_BUILD
          ? resolve(process.env.MAEK_TEST_BUILD)
          : join(directory, 'app-build')
        if (!process.env.MAEK_TEST_BUILD)
          execFileSync(
            join(root, 'node_modules/.bin/electron-vite'),
            ['build', '--outDir', appBuild],
            { cwd: root, stdio: 'pipe' }
          )
      }
      // Outside the profile: the app refuses to open its own data folder as a workspace.
      const workspace = join(directory, `${entry.name}-${iteration + 1}-workspace`)
      await mkdir(join(workspace, '.maek'), { recursive: true })
      const name = entry.workbook ? 'Document.xlsx' : 'Document.md'
      const note = join(workspace, name)
      await writeFile(note, bytes)
      await writeFile(
        join(workspace, '.maek/tabs.json'),
        JSON.stringify({
          version: 5,
          activeTabId: note,
          tabs: [
            {
              id: note,
              name,
              parentName: 'workspace',
              isEphemeral: false,
              viewKind: entry.workbook ? 'preview' : 'editor'
            }
          ]
        })
      )
      await writeFile(
        join(profile, 'maeknote-app-config.json'),
        JSON.stringify({
          lastWorkspacePath: workspace,
          hasCompletedInitialWorkspaceSetup: true,
          hasSeenOnboarding: true,
          maekWorkspaces: [{ path: workspace, name: 'workspace' }]
        })
      )
      config.mainEntry = join(appBuild, 'main/index.js')
    }
    const configPath = join(profile, 'config.json')
    await writeFile(configPath, JSON.stringify(config))
    const env = { ...process.env, MAEK_RENDER_RECOVERY_CONFIG: configPath }
    delete env.ELECTRON_RUN_AS_NODE
    delete env.ELECTRON_RENDERER_URL
    const child = spawn(
      join(root, 'node_modules/.bin/electron'),
      [join(root, 'tests/lib/renderRecoveryLauncher.cjs')],
      { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] }
    )
    let log = ''
    child.stdout.on('data', (chunk) => {
      log += chunk
    })
    child.stderr.on('data', (chunk) => {
      log += chunk
    })
    const kill = setTimeout(() => child.kill('SIGKILL'), 35000)
    const exit = await new Promise((resolveExit) =>
      child.on('exit', (code, signal) => resolveExit({ code, signal }))
    )
    clearTimeout(kill)
    await writeFile(join(profile, 'process.log'), log)
    let result
    try {
      result = JSON.parse(await readFile(config.result, 'utf8'))
    } catch {
      result = { outcome: 'no-result', exit, log: log.slice(-2000) }
    }
    summary.push({ name: entry.name, iteration: iteration + 1, ...result })
    await writeFile(join(directory, 'summary.json'), JSON.stringify(summary, null, 2))
    console.log(
      JSON.stringify({
        name: entry.name,
        iteration: iteration + 1,
        outcome: result.outcome,
        observation: result.observation && {
          ...result.observation,
          errors: result.observation.errors.map((error) => error.message ?? error.rejection)
        },
        peakRendererWorkingSetKiB: result.peakRendererWorkingSetKiB,
        processEvents: result.processEvents,
        error: result.error
      })
    )
  }
await writeFile(
  join(directory, 'meta.json'),
  JSON.stringify(
    {
      ...meta,
      repeats,
      profileCpu,
      sourceUnchanged: meta.sourceHash === (await sourceFingerprint())
    },
    null,
    2
  )
)
const passing = [
  'completed',
  'app-document-ready',
  'app-document-not-ready',
  'forced-crash-observed'
]
const failed = summary.filter(
  (entry) => !passing.includes(entry.outcome) || entry.recoveredAfterExplicitReload === false
)
if (failed.length) {
  console.error('Failed:', failed.map((entry) => entry.name).join(', '))
  process.exitCode = 1
}

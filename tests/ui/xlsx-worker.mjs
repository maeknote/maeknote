// Run after electron-vite build. Uses the real bundled worker from a dependency-free ASAR.
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, cp, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import { createPackage } from '@electron/asar'
import * as XLSX from 'xlsx'
const require = createRequire(import.meta.url)
const directory = await mkdtemp(join(tmpdir(), 'maek-xlsx-worker-'))
const packageRoot = join(directory, 'package')
await mkdir(join(packageRoot, 'main/workers'), { recursive: true })
await cp(
  resolve('out/main/workers/xlsxPreviewWorker.js'),
  join(packageRoot, 'main/workers/xlsxPreviewWorker.js')
)
await cp(resolve('out/main/chunks'), join(packageRoot, 'main/chunks'), { recursive: true })
await build({
  entryPoints: [resolve('src/main/preview/xlsx/supervisor.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
  outfile: join(packageRoot, 'main/supervisor.cjs')
})
await createPackage(packageRoot, join(directory, 'app.asar'))
const book = XLSX.utils.book_new()
XLSX.utils.book_append_sheet(
  book,
  XLSX.utils.aoa_to_sheet(
    Array.from({ length: 5000 }, (_, row) =>
      Array.from({ length: 60 }, (_, column) => `${row}:${column}`)
    )
  ),
  'Dense'
)
XLSX.utils.book_append_sheet(
  book,
  XLSX.utils.aoa_to_sheet([['late']], { origin: 'C5000' }),
  'Sparse'
)
await writeFile(
  join(directory, 'book.xlsx'),
  XLSX.write(book, { type: 'buffer', bookType: 'xlsx', compression: true })
)
await writeFile(join(directory, 'bad.xlsx'), 'not a spreadsheet')
await writeFile(
  join(directory, 'launcher.cjs'),
  `
const { app, utilityProcess } = require('electron')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const { XlsxPreviewSupervisor } = require('./app.asar/main/supervisor.cjs')
app.setPath('userData', path.join(__dirname, 'profile'))
const request = (requestId, extra = {}) => ({ requestId, tabSessionId: 'smoke', filePath: path.join(__dirname, 'book.xlsx'), ...extra })
const report = {}
const deadline = setTimeout(() => { console.error('XLSX smoke timed out'); app.exit(1) }, 30000)
app.whenReady().then(async () => {
  const service = new XlsxPreviewSupervisor()
  const dense = await service.read(1, request('dense'))
  assert.equal(dense.success, true, JSON.stringify(dense))
  assert.equal(dense.grid.rowCount, 1000)
  assert.equal(dense.grid.originalRows, 5000)
  assert.equal(dense.grid.cells[999][59], '999:59')
  report.dense = { rows: dense.grid.rowCount, originalRows: dense.grid.originalRows, bytes: dense.estimatedBytes }
  const sparse = await service.read(1, request('sparse', { sheet: 'Sparse', sourceVersion: dense.sourceVersion }))
  assert.equal(sparse.success, true, JSON.stringify(sparse))
  assert.equal(sparse.grid.originalRows, 5000)
  assert.equal(sparse.grid.truncated, true)
  const changed = await service.read(1, request('changed', { sourceVersion: '0'.repeat(64) }))
  assert.equal(changed.code, 'changed')
  const malformed = await service.read(1, request('malformed', { filePath: path.join(__dirname, 'bad.xlsx') }))
  assert.equal(malformed.success, false)
  const cancelled = service.read(1, request('cancelled'))
  service.cancel(1, 'cancelled')
  assert.equal((await cancelled).code, 'cancelled')
  const pending = Array.from({ length: 6 }, (_, index) => service.read(2, request('queued-' + index)))
  const completed = await Promise.all(pending)
  assert.ok(completed.some(value => value.code === 'busy'))
  assert.ok(completed.some(value => value.success))
  service.shutdown()
  const timed = new XlsxPreviewSupervisor(() => utilityProcess.fork(path.join(__dirname, 'app.asar/main/workers/xlsxPreviewWorker.js'), [], { serviceName: 'XLSX timeout smoke', execArgv: ['--max-old-space-size=256'], stdio: 'ignore' }), 1)
  assert.equal((await timed.read(1, request('timeout'))).code, 'timeout')
  timed.shutdown()
  // Let the cancellation-before-spawn path receive spawn and terminate the child.
  await new Promise(resolve => setTimeout(resolve, 250))
  report.checks = ['asar-without-node-modules', 'dense', 'selected-sparse', 'source-version', 'malformed', 'cancel', 'bounded-queue', 'timeout']
  fs.writeFileSync(path.join(__dirname, 'result.json'), JSON.stringify(report))
  clearTimeout(deadline)
  app.exit(0)
}).catch(error => { console.error(error); app.exit(1) })
`
)
const executable = require('electron')
const environment = { ...process.env }
delete environment.ELECTRON_RUN_AS_NODE
const child = spawn(executable, [join(directory, 'launcher.cjs')], {
  cwd: directory,
  env: environment,
  stdio: ['ignore', 'pipe', 'pipe']
})
let output = ''
child.stdout.on('data', (data) => {
  output += data
})
child.stderr.on('data', (data) => {
  output += data
})
const watchdog = setTimeout(() => child.kill('SIGKILL'), 35000)
const code = await new Promise((resolve, reject) => {
  child.on('error', reject)
  child.on('exit', resolve)
})
clearTimeout(watchdog)
assert.equal(code, 0, output)
console.log(await readFile(join(directory, 'result.json'), 'utf8'))
console.log(`Evidence: ${directory}`)

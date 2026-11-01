// Run the production copy helper against a real ASAR in Electron.
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { createPackage } from '@electron/asar'
import { build } from 'esbuild'
const directory = await mkdtemp(join(tmpdir(), 'maek-guide-copy-'))
const source = join(directory, 'source')
await mkdir(join(source, 'nested', 'empty'), { recursive: true })
await writeFile(join(source, 'nested', 'guide.md'), '# Guide\n')
await writeFile(join(source, 'binary.bin'), Buffer.from([0, 255, 1]))
await createPackage(source, join(directory, 'guide.asar'))
await build({
  entryPoints: [resolve('src/main/onboarding/copyBundledDirectory.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: join(directory, 'copy.cjs')
})
await writeFile(
  join(directory, 'main.cjs'),
  `
const {app}=require('electron');const {copyBundledDirectory}=require('./copy.cjs');const fs=require('node:fs/promises');const path=require('node:path');const assert=require('node:assert/strict');
app.setPath('userData',path.join(__dirname,'profile'));
app.whenReady().then(async()=>{
 const source=path.join(__dirname,'guide.asar');const output=path.join(__dirname,'copied');
 await copyBundledDirectory(source,output);
 assert.equal(await fs.readFile(path.join(output,'nested/guide.md'),'utf8'),'# Guide\\n');
 assert.deepEqual(await fs.readFile(path.join(output,'binary.bin')),Buffer.from([0,255,1]));
 assert.ok((await fs.stat(path.join(output,'nested/empty'))).isDirectory());
 await assert.rejects(copyBundledDirectory(source,output),{code:'EEXIST'});
 console.log('ASAR guide copy: nested text, binary, empty directory, collision passed');app.exit(0)
}).catch(error=>{console.error(error);app.exit(1)})
`
)
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(createRequire(import.meta.url)('electron'), [join(directory, 'main.cjs')], {
  env,
  stdio: ['ignore', 'pipe', 'pipe']
})
let output = ''
child.stdout.on('data', (value) => {
  output += value
})
child.stderr.on('data', (value) => {
  output += value
})
const watchdog = setTimeout(() => child.kill('SIGKILL'), 15000)
const code = await new Promise((resolveExit, reject) => {
  child.once('error', reject)
  child.once('exit', resolveExit)
})
clearTimeout(watchdog)
assert.equal(code, 0, output)
console.log(output.trim())
console.log(`Evidence: ${directory}`)

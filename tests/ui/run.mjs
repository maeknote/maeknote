#!/usr/bin/env node
// Runs the window tests in this folder, one Electron window at a time.
//
//   npm run test:ui                         build the app, then run every test
//   npm run test:ui -- kanban-drop          run only the named tests
//   npm run test:ui -- --no-build           reuse the current out/ build
//
// Each file is a standalone script with its own temporary profile and workspace,
// so `node tests/ui/<name>.mjs` works too once out/ exists.

import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const folder = dirname(fileURLToPath(import.meta.url))
const root = resolve(folder, '../..')
const timeoutMs = 180_000

const all = readdirSync(folder)
  .filter((file) => file.endsWith('.mjs') && file !== 'run.mjs')
  .map((file) => file.slice(0, -'.mjs'.length))
const args = process.argv.slice(2)
const names = args.filter((arg) => !arg.startsWith('--'))
const unknown = names.filter((name) => !all.includes(name))
if (unknown.length) {
  console.error(`Unknown test: ${unknown.join(', ')}\nAvailable: ${all.join(', ')}`)
  process.exit(1)
}

function run(command, commandArgs, env = {}) {
  return new Promise((done) => {
    let output = ''
    const child = spawn(command, commandArgs, { cwd: root, env: { ...process.env, ...env } })
    child.stdout.on('data', (chunk) => (output += chunk))
    child.stderr.on('data', (chunk) => (output += chunk))
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs)
    child.on('error', (error) => {
      clearTimeout(timer)
      done({ ok: false, output: String(error) })
    })
    child.on('exit', (code, signal) => {
      clearTimeout(timer)
      done({ ok: code === 0, output: signal ? `${output}\nStopped by ${signal}` : output })
    })
  })
}

if (args.includes('--no-build')) {
  if (!existsSync(join(root, 'out/main/index.js'))) {
    console.error('There is no build in out/. Run without --no-build.')
    process.exit(1)
  }
} else {
  console.log('Building the app...')
  const cli = join(root, 'node_modules/electron-vite/bin/electron-vite.js')
  const build = await run(process.execPath, [cli, 'build'])
  if (!build.ok) {
    console.error(build.output)
    process.exit(1)
  }
}

const failed = []
for (const name of names.length ? names : all) {
  const started = Date.now()
  const result = await run(process.execPath, [join(folder, `${name}.mjs`)], {
    MAEK_TEST_BUILD: join(root, 'out')
  })
  const seconds = ((Date.now() - started) / 1000).toFixed(1)
  console.log(`${result.ok ? '✔' : '✖'} ${name} (${seconds}s)`)
  if (!result.ok) {
    failed.push(name)
    console.log(result.output.trim().split('\n').slice(-60).join('\n'))
  }
}
if (failed.length) {
  console.error(`\nFailed: ${failed.join(', ')}`)
  process.exit(1)
}
console.log('\nAll window tests passed')

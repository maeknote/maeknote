import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'

const require = createRequire(import.meta.url)
const brand = require('../../brand.json')
const pkg = require('../../package.json')

test('the default package is unsigned and carries no update feed', () => {
  const config = require('../../electron-builder.cjs')
  assert.equal(config.mac.identity, null)
  assert.equal(config.mac.notarize, undefined)
  assert.equal(config.publish, null)
})

test('official releases must be signed and update from the feed in brand.json', () => {
  const config = require('../../electron-builder.release.cjs')
  assert.equal('identity' in config.mac, false)
  assert.equal(config.mac.forceCodeSigning, true)
  assert.equal(config.mac.notarize, true)
  assert.deepEqual(config.publish, { provider: 'github', ...brand.updates })
  assert.match(pkg.scripts['release:build:mac'], /--config electron-builder\.release\.cjs/)
})

test('the profile folder name follows the brand name', () => {
  assert.equal(pkg.productName, brand.name)
})

test('a package without an update feed never asks an update server', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'maek-packaging-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(
    join(dir, 'electron.js'),
    'export const app = { isPackaged: true, getPath: () => globalThis.updaterTest.dir }\nexport const BrowserWindow = {}\n'
  )
  writeFileSync(
    join(dir, 'electron-updater.js'),
    `const record = async () => { globalThis.updaterTest.requests++; return { isUpdateAvailable: false } }
export const autoUpdater = { on() {}, once() {}, removeListener() {}, checkForUpdates: record, quitAndInstall: record }
`
  )
  globalThis.updaterTest = { dir, requests: 0 }
  process.resourcesPath = dir
  t.after(() => {
    delete globalThis.updaterTest
    delete process.resourcesPath
  })
  const updater = await loadTs('src/main/updater.ts', {
    alias: {
      electron: join(dir, 'electron.js'),
      'electron-updater': join(dir, 'electron-updater.js')
    }
  })

  assert.equal(updater.updatesEnabled(), false)
  assert.deepEqual(await updater.checkForUpdates(), { status: 'not-available' })
  assert.equal(updater.installUpdateNow().success, false)
  assert.equal(globalThis.updaterTest.requests, 0)

  writeFileSync(join(dir, 'app-update.yml'), 'provider: github\n')
  assert.equal(updater.updatesEnabled(), true)
  await updater.checkForUpdates()
  assert.equal(globalThis.updaterTest.requests, 1)
})

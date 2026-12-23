// CI takes its Node from .nvmrc. The app runs on the Node inside Electron, and the two can behave
// differently: copying a folder into an existing one works in 24.3 and fails in 24.24.

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import electron from 'electron'

test('.nvmrc names the Node version inside Electron', () => {
  const inElectron = execFileSync(electron, ['-p', 'process.versions.node'], {
    encoding: 'utf8',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
  })
  assert.equal(readFileSync('.nvmrc', 'utf8').trim(), inElectron.trim())
})

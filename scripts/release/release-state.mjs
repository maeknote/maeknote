import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const dist = resolve(process.env.DIST_DIR || join(root, 'dist'))
const path = join(dist, 'release-state.json')
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], {
  cwd: root,
  encoding: 'utf8'
}).trim()
const hash = (name) =>
  createHash('sha256')
    .update(readFileSync(join(dist, name)))
    .digest('hex')
const zip = `maeknote-${version}-mac.zip`
const command = process.argv[2]

if (execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim()) {
  throw new Error('Commit or resolve working tree changes before using release artifacts')
}
if (command === 'record') {
  if (existsSync(path))
    throw new Error('Release state already exists; verify it or start a clean build')
  writeFileSync(
    path,
    JSON.stringify(
      { version, sourceCommit, zip, zipSha256: hash(zip), dmgSha256: hash('maeknote.dmg') },
      null,
      2
    ) + '\n'
  )
} else if (command === 'verify' || command === 'stapled') {
  const state = JSON.parse(readFileSync(path, 'utf8'))
  if (state.version !== version || state.sourceCommit !== sourceCommit || state.zip !== zip) {
    throw new Error('Release state does not match the current version/source commit')
  }
  if (state.zipSha256 !== hash(zip)) throw new Error('Release ZIP changed since recording')
  if (command === 'stapled') {
    execFileSync('xcrun', ['stapler', 'validate', join(dist, 'maeknote.dmg')], { stdio: 'inherit' })
    state.dmgSha256 = hash('maeknote.dmg')
    writeFileSync(path, JSON.stringify(state, null, 2) + '\n')
  } else if (state.dmgSha256 !== hash('maeknote.dmg')) {
    throw new Error(
      'Release DMG changed since recording; validate stapling before refreshing state'
    )
  }
} else {
  throw new Error('Usage: node scripts/release/release-state.mjs record|verify|stapled')
}
console.log(`[release] ${command}: ${path}`)

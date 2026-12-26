import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import os, { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { setTimeout } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createPackageWithOptions, getRawHeader } from '@electron/asar'
import { AppUpdater } from 'electron-updater/out/AppUpdater.js'
import { parse, stringify } from 'yaml'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const macOnly = { skip: process.platform !== 'darwin' }

const fakeGh = `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const args = process.argv.slice(2)
const file = process.env.MOCK_GH_STATE
const state = JSON.parse(fs.readFileSync(file, 'utf8'))
fs.appendFileSync(process.env.MOCK_GH_LOG, JSON.stringify(args) + '\\n')
function save() { fs.writeFileSync(file, JSON.stringify(state)) }
if (args[0] === 'auth') process.exit(0)
if (args[0] === 'api') {
  if (state.apiFailure) process.exit(1)
  if (state.draft !== null) console.log(state.draft)
} else if (args[0] === 'release' && args[1] === 'create') {
  state.draft = true
  state.notes = fs.readFileSync(args[args.indexOf('--notes-file') + 1], 'utf8')
  save()
} else if (args[0] === 'release' && args[1] === 'edit') {
  const index = args.indexOf('--notes-file')
  if (index !== -1) state.notes = fs.readFileSync(args[index + 1], 'utf8')
  if (args.includes('--draft=false')) {
    if (state.publishFailure) process.exit(1)
    if (!state.ignorePublish) state.draft = false
  }
  save()
} else if (args[0] === 'release' && args[1] === 'upload') {
  if (state.uploadFailure) process.exit(1)
  state.assets = args.slice(3, args.indexOf('--repo')).map(p => path.basename(p))
  if (state.missingAsset) state.assets = state.assets.filter(p => !p.endsWith('.zip'))
  save()
} else if (args[0] === 'release' && args[1] === 'view') {
  const field = args[args.indexOf('--json') + 1]
  if (field === 'assets') console.log(state.assets.join('\\n'))
  else if (field === 'isDraft') console.log(state.draft)
  else if (field === 'url') console.log('https://example.invalid/release')
  else process.exit(2)
} else process.exit(2)
`

function put(path, contents) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, contents)
}

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'maek release test '))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  cpSync(join(root, 'scripts/release'), join(dir, 'scripts/release'), { recursive: true })
  put(
    join(dir, 'brand.json'),
    JSON.stringify({ updates: { owner: 'fixture', repo: 'default-feed' } })
  )
  symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'), 'dir')
  const pkg = { version: '9.8.7', dependencies: { zod: '^4.0.0', 'better-sqlite3': '^12.0.0' } }
  put(join(dir, 'package.json'), JSON.stringify(pkg))
  put(
    join(dir, 'package-lock.json'),
    JSON.stringify({ version: pkg.version, packages: { '': { version: pkg.version } } })
  )
  put(join(dir, '.gitignore'), '/dist/\n/node_modules/\n/bin/\n/payload/\n')
  const dist = join(dir, 'dist')
  const app = join(dir, 'payload/Maek Note.app')
  const source = join(dir, 'payload/source')
  put(
    join(app, 'Contents/Info.plist'),
    `<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>${pkg.version}</string><key>LSMinimumSystemVersion</key><string>13.0</string></dict></plist>`
  )
  put(join(source, 'package.json'), JSON.stringify(pkg))
  for (const name of [
    'out/main/index.js',
    'out/main/workers/fileWatcherWorker.js',
    'out/preload/index.js',
    'out/renderer/index.html',
    'resources/icon.png',
    'resources/onboarding-guide/Maek Note Guide/Welcome.md',
    'node_modules/better-sqlite3/prebuilds/darwin-arm64.node',
    ...Object.keys(pkg.dependencies).map((name) => `node_modules/${name}/package.json`)
  ])
    put(join(source, name), name.endsWith('.json') ? '{}' : 'fixture')
  async function zip({ feed = 'default-feed', notices = true } = {}) {
    for (const name of ['LICENSE.txt', 'LICENSES.chromium.html'])
      put(join(app, 'Contents/Resources', name), 'fixture')
    if (notices) put(join(app, 'Contents/Resources/THIRD_PARTY_NOTICES.txt'), 'fixture')
    put(
      join(app, 'Contents/Resources/app-update.yml'),
      stringify({ provider: 'github', owner: 'fixture', repo: feed })
    )
    const archive = join(app, 'Contents/Resources/app.asar')
    mkdirSync(dirname(archive), { recursive: true })
    await createPackageWithOptions(source, archive, { unpack: '**/*.node' })
    // @electron/asar resolves before its output stream has flushed every file.
    const { header, headerSize } = getRawHeader(archive)
    const packedSize = (entry) => {
      if (entry.files) {
        return Object.values(entry.files).reduce((sum, child) => sum + packedSize(child), 0)
      }
      return entry.unpacked ? 0 : entry.size
    }
    while (statSync(archive).size < 8 + headerSize + packedSize(header)) await setTimeout(5)
    mkdirSync(dist, { recursive: true })
    rmSync(join(dist, 'maeknote-9.8.7-mac.zip'), { force: true })
    execFileSync('/usr/bin/ditto', [
      '-c',
      '-k',
      '--keepParent',
      app,
      join(dist, 'maeknote-9.8.7-mac.zip')
    ])
  }
  await zip()
  put(join(dist, 'maeknote.dmg'), 'DMG fixture after stapling')
  const sha = (name) =>
    createHash('sha512')
      .update(readFileSync(join(dist, name)))
      .digest('base64')
  put(
    join(dist, 'latest-mac.yml'),
    stringify({
      version: pkg.version,
      files: ['maeknote-9.8.7-mac.zip', 'maeknote.dmg'].map((name) => ({
        url: name,
        sha512: sha(name),
        size: readFileSync(join(dist, name)).length
      })),
      path: 'maeknote-9.8.7-mac.zip',
      sha512: sha('maeknote-9.8.7-mac.zip')
    })
  )
  put(join(dir, 'bin/gh'), fakeGh)
  chmodSync(join(dir, 'bin/gh'), 0o755)
  put(
    join(dir, 'bin/xcrun'),
    '#!/bin/bash\n[[ "$1 $2" == "stapler validate" ]] || exit 2\nexit "${MOCK_STAPLER_FAIL:-0}"\n'
  )
  chmodSync(join(dir, 'bin/xcrun'), 0o755)
  put(join(dist, 'remote.json'), JSON.stringify({ draft: null, assets: [] }))
  const env = {
    ...process.env,
    DIST_DIR: dist,
    PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
    MOCK_GH_STATE: join(dist, 'remote.json'),
    MOCK_GH_LOG: join(dist, 'commands.jsonl')
  }
  for (const key of [
    'RELEASE_TAG',
    'RELEASE_NOTES_FILE',
    'RELEASE_DRAFT_ONLY',
    'RELEASE_DRY_RUN',
    'RELEASE_ALLOW_PUBLISHED_OVERWRITE'
  ])
    delete env[key]
  env.RELEASE_REPO = 'fixture/releases'
  function run(script, args = [], overrides = {}) {
    const shell = script.endsWith('.sh')
    return spawnSync(
      shell ? '/bin/bash' : process.execPath,
      [join(dir, 'scripts/release', script), ...args],
      { cwd: dir, env: { ...env, ...overrides }, encoding: 'utf8' }
    )
  }
  function git(...args) {
    return execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
  }
  git('init', '-q')
  git('add', '.')
  git(
    '-c',
    'user.name=Release Test',
    '-c',
    'user.email=release@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'fixture'
  )
  assert.equal(run('release-state.mjs', ['record']).status, 0)
  return {
    dir,
    dist,
    source,
    app,
    run,
    zip,
    git,
    remote: () => JSON.parse(readFileSync(env.MOCK_GH_STATE, 'utf8')),
    configure: (values) =>
      put(env.MOCK_GH_STATE, JSON.stringify({ draft: null, assets: [], ...values })),
    commands: () =>
      existsSync(env.MOCK_GH_LOG)
        ? readFileSync(env.MOCK_GH_LOG, 'utf8').trim().split('\n').map(JSON.parse)
        : []
  }
}

function success(result) {
  assert.equal(result.status, 0, result.stdout + result.stderr)
}
const mutation = (args) => args[0] === 'release' && ['create', 'upload', 'edit'].includes(args[1])
const publication = (args) => args.includes('--draft=false')

test(
  'new release publishes only after upload and remote asset verification',
  macOnly,
  async (t) => {
    const f = await fixture(t)
    success(f.run('publish-public-release.sh'))
    assert.equal(f.remote().draft, false)
    const commands = f.commands()
    const upload = commands.findIndex((args) => args[1] === 'upload')
    const verify = commands.findIndex((args) => args.includes('assets'))
    const publish = commands.findIndex(publication)
    assert.ok(upload < verify && verify < publish)
    assert.ok(f.remote().notes.includes(`<!-- maeknote-source: ${f.git('rev-parse', 'HEAD')} -->`))
  }
)

test(
  'existing draft refreshes notes with the source SHA and stays draft when requested',
  macOnly,
  async (t) => {
    const f = await fixture(t)
    f.configure({ draft: true })
    success(f.run('publish-public-release.sh', [], { RELEASE_DRAFT_ONLY: '1' }))
    assert.equal(f.remote().draft, true)
    assert.ok(f.remote().notes.includes(`<!-- maeknote-source: ${f.git('rev-parse', 'HEAD')} -->`))
    assert.ok(!f.commands().some((args) => args[1] === 'create' || publication(args)))
  }
)

test('draft-only mode creates a new draft without publishing it', macOnly, async (t) => {
  const f = await fixture(t)
  success(f.run('publish-public-release.sh', [], { RELEASE_DRAFT_ONLY: '1' }))
  assert.equal(f.remote().draft, true)
  assert.ok(f.commands().some((args) => args[1] === 'create'))
  assert.ok(!f.commands().some(publication))
})

test('published release cannot be mutated by an ordinary retry', macOnly, async (t) => {
  const f = await fixture(t)
  f.configure({ draft: false })
  assert.notEqual(f.run('publish-public-release.sh').status, 0)
  assert.ok(!f.commands().some(mutation))
})

test('explicit overwrite mode can replace a published release', macOnly, async (t) => {
  const f = await fixture(t)
  f.configure({ draft: false })
  success(f.run('publish-public-release.sh', [], { RELEASE_ALLOW_PUBLISHED_OVERWRITE: '1' }))
  assert.equal(f.remote().draft, false)
  assert.ok(f.commands().some((args) => args[1] === 'upload'))
})

for (const mode of ['uploadFailure', 'missingAsset', 'publishFailure', 'ignorePublish']) {
  test(`${mode} stops the workflow and cannot report success`, macOnly, async (t) => {
    const f = await fixture(t)
    f.configure({ [mode]: true })
    assert.notEqual(f.run('publish-public-release.sh').status, 0)
    assert.equal(f.remote().draft, true)
    if (mode === 'uploadFailure' || mode === 'missingAsset')
      assert.ok(!f.commands().some(publication))
  })
}

test('API failure is not treated as an absent release', macOnly, async (t) => {
  const f = await fixture(t)
  f.configure({ apiFailure: true })
  assert.notEqual(f.run('publish-public-release.sh').status, 0)
  assert.ok(!f.commands().some(mutation))
})

test('dry run refreshes local DMG metadata without any remote mutation', macOnly, async (t) => {
  const f = await fixture(t)
  const path = join(f.dist, 'latest-mac.yml')
  const metadata = parse(readFileSync(path, 'utf8'))
  metadata.files[1].sha512 = 'before-stapling'
  put(path, stringify(metadata))
  success(f.run('publish-public-release.sh', [], { RELEASE_DRY_RUN: '1' }))
  assert.notEqual(parse(readFileSync(path, 'utf8')).files[1].sha512, 'before-stapling')
  assert.ok(!f.commands().some(mutation))
})

test('the feed names the oldest system that can start the app', macOnly, async (t) => {
  const f = await fixture(t)
  const path = join(f.dist, 'latest-mac.yml')
  assert.notEqual(f.run('verify-release-metadata.mjs').status, 0)
  // A retry refreshes the same file again.
  success(f.run('refresh-latest-mac-dmg-metadata.mjs'))
  success(f.run('refresh-latest-mac-dmg-metadata.mjs'))
  const { minimumSystemVersion } = parse(readFileSync(path, 'utf8'))
  assert.equal(minimumSystemVersion, '22.0.0')
  success(f.run('verify-release-metadata.mjs'))

  // The check that installed apps run before they download an update.
  const updater = new (class extends AppUpdater {
    constructor() {
      super(null, { version: '1.0.0', whenReady: async () => {}, onQuit: () => undefined })
    }
  })()
  updater.logger = null
  for (const [darwin, supported] of [
    ['21.6.0', false],
    ['22.1.0', true],
    ['25.6.0', true]
  ]) {
    t.mock.method(os, 'release', () => darwin)
    assert.equal(updater.checkIfUpdateSupported({ minimumSystemVersion }), supported, darwin)
  }
})

test('stale ZIP metadata blocks all remote calls', macOnly, async (t) => {
  const f = await fixture(t)
  const path = join(f.dist, 'latest-mac.yml')
  const metadata = parse(readFileSync(path, 'utf8'))
  metadata.files[0].sha512 = 'bad'
  put(path, stringify(metadata))
  assert.notEqual(f.run('publish-public-release.sh').status, 0)
  assert.ok(!f.commands().some(mutation))
})

test('recorded artifact hash and source commit must survive retries', macOnly, async (t) => {
  const f = await fixture(t)
  success(f.run('release-state.mjs', ['verify']))
  const path = join(f.dist, 'maeknote.dmg')
  const original = readFileSync(path)
  put(path, 'unexpected replacement')
  assert.notEqual(f.run('release-state.mjs', ['verify']).status, 0)
  put(path, original)
  f.git(
    '-c',
    'user.name=Release Test',
    '-c',
    'user.email=release@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '--allow-empty',
    '-qm',
    'different commit'
  )
  assert.notEqual(f.run('release-state.mjs', ['verify']).status, 0)
})

test('lockfile mismatch blocks upload', macOnly, async (t) => {
  const f = await fixture(t)
  put(
    join(f.dir, 'package-lock.json'),
    JSON.stringify({ version: '9.8.6', packages: { '': { version: '9.8.6' } } })
  )
  assert.notEqual(f.run('verify-release-metadata.mjs').status, 0)
})

test('stapling refreshes only the DMG hash after ticket validation', macOnly, async (t) => {
  const f = await fixture(t)
  const path = join(f.dist, 'release-state.json')
  const original = JSON.parse(readFileSync(path, 'utf8'))
  put(join(f.dist, 'maeknote.dmg'), 'DMG with a stapled ticket')
  assert.notEqual(f.run('release-state.mjs', ['stapled'], { MOCK_STAPLER_FAIL: '1' }).status, 0)
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), original)
  success(f.run('release-state.mjs', ['stapled']))
  const next = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(next.zipSha256, original.zipSha256)
  assert.notEqual(next.dmgSha256, original.dmgSha256)
  success(f.run('release-state.mjs', ['verify']))
  put(join(f.dist, 'maeknote-9.8.7-mac.zip'), 'changed ZIP')
  assert.notEqual(f.run('release-state.mjs', ['stapled']).status, 0)
})

test(
  'record refuses to overwrite recovery state or accept uncommitted source',
  macOnly,
  async (t) => {
    const f = await fixture(t)
    const path = join(f.dist, 'release-state.json')
    const original = readFileSync(path, 'utf8')
    assert.notEqual(f.run('release-state.mjs', ['record']).status, 0)
    assert.equal(readFileSync(path, 'utf8'), original)
    put(join(f.dir, 'uncommitted.txt'), 'uncommitted')
    assert.notEqual(f.run('release-state.mjs', ['verify']).status, 0)
  }
)

for (const [fault, message] of Object.entries({
  worker: /fileWatcherWorker\.js/,
  native: /native binary must exist outside/,
  guide: /onboarding guide is missing/,
  state: /workspace state must not be packaged/,
  version: /versions must match/,
  feed: /update feed is missing/,
  notices: /Missing THIRD_PARTY_NOTICES\.txt/
})) {
  test(`ZIP verifier rejects a payload with invalid ${fault}`, macOnly, async (t) => {
    const f = await fixture(t)
    if (fault === 'worker') rmSync(join(f.source, 'out/main/workers/fileWatcherWorker.js'))
    if (fault === 'native')
      rmSync(join(f.source, 'node_modules/better-sqlite3/prebuilds/darwin-arm64.node'))
    if (fault === 'guide') rmSync(join(f.source, 'resources/onboarding-guide'), { recursive: true })
    if (fault === 'state')
      put(join(f.source, 'resources/onboarding-guide/Maek Note Guide/.maek/config.json'), '{}')
    if (fault === 'version')
      put(join(f.source, 'package.json'), JSON.stringify({ version: '9.8.6' }))
    rmSync(join(f.app, 'Contents/Resources'), { recursive: true })
    await f.zip({ feed: { feed: 'someone-else' }, notices: { notices: false } }[fault])
    const result = f.run('verify-mac-update-zip.mjs', [join(f.dist, 'maeknote-9.8.7-mac.zip')])
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, message)
  })
}

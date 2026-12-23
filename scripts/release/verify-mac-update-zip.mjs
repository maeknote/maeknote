import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { extractFile, listPackage, statFile } from '@electron/asar'
import { parse } from 'yaml'

const zipPath = process.argv[2]

if (!zipPath) {
  console.error('Usage: node scripts/release/verify-mac-update-zip.mjs <zip-path>')
  process.exit(1)
}

const workDir = mkdtempSync(join(tmpdir(), 'maeknote-update-zip-'))
const appPath = join(workDir, 'Maek Note.app')

function run(command, args) {
  execFileSync(command, args, { stdio: 'inherit' })
}

try {
  run('/usr/bin/ditto', ['-x', '-k', zipPath, workDir])

  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
  const sourcePackage = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const { version } = sourcePackage
  const bundleVersion = execFileSync(
    '/usr/bin/plutil',
    [
      '-extract',
      'CFBundleShortVersionString',
      'raw',
      '-o',
      '-',
      join(appPath, 'Contents/Info.plist')
    ],
    { encoding: 'utf8' }
  ).trim()
  const archive = join(appPath, 'Contents/Resources/app.asar')
  const entries = listPackage(archive)
  const packaged = JSON.parse(extractFile(archive, 'package.json').toString())
  if (
    bundleVersion !== version ||
    packaged.version !== version ||
    basename(zipPath) !== `maeknote-${version}-mac.zip`
  ) {
    throw new Error('Update ZIP filename, bundle and packaged versions must match package.json')
  }
  const { updates } = JSON.parse(readFileSync(join(root, 'brand.json'), 'utf8'))
  const feedPath = join(appPath, 'Contents/Resources/app-update.yml')
  const feed = existsSync(feedPath) ? parse(readFileSync(feedPath, 'utf8')) : {}
  if (feed.owner !== updates.owner || feed.repo !== updates.repo) {
    throw new Error('Official update feed is missing; build with electron-builder.release.cjs')
  }
  for (const file of ['LICENSE.txt', 'THIRD_PARTY_NOTICES.txt', 'LICENSES.chromium.html']) {
    if (!existsSync(join(appPath, 'Contents/Resources', file))) throw new Error(`Missing ${file}`)
  }
  for (const [name, range] of Object.entries(sourcePackage.dependencies)) {
    if (packaged.dependencies?.[name] !== range) {
      throw new Error(`Packaged dependency does not match source: ${name}`)
    }
  }
  for (const required of [
    'out/main/index.js',
    'out/main/workers/fileWatcherWorker.js',
    'out/preload/index.js',
    'out/renderer/index.html',
    'resources/icon.png',
    ...Object.keys(sourcePackage.dependencies).map((name) => `node_modules/${name}/package.json`)
  ]) {
    extractFile(archive, required)
  }
  const natives = entries.filter((entry) =>
    entry.startsWith('/node_modules/better-sqlite3/prebuilds/darwin-')
  )
  if (
    !natives.length ||
    !natives.every(
      (native) =>
        statFile(archive, native.slice(1)).unpacked && existsSync(`${archive}.unpacked${native}`)
    )
  ) {
    throw new Error('better-sqlite3 native binary must exist outside app.asar')
  }
  if (!entries.some((entry) => entry.startsWith('/resources/onboarding-guide/Maek Note Guide/'))) {
    throw new Error('Bundled onboarding guide is missing')
  }
  if (entries.some((entry) => /(^|\/)\.maek(\/|$)|(^|\/)database\.sqlite(?:-|$)/.test(entry))) {
    throw new Error('Generated workspace state must not be packaged inside app.asar')
  }

  const unpackedGuideListing = execFileSync(
    '/usr/bin/find',
    [appPath, '-path', '*/app.asar.unpacked/resources/onboarding-guide*', '-print'],
    { encoding: 'utf8' }
  )
  if (unpackedGuideListing.trim()) {
    throw new Error('onboarding guide must not be packaged in app.asar.unpacked')
  }

  const generatedStateListing = execFileSync(
    '/usr/bin/find',
    [appPath, '(', '-path', '*/.maek', '-o', '-name', 'database.sqlite', ')', '-print'],
    { encoding: 'utf8' }
  )
  if (generatedStateListing.trim()) {
    throw new Error('generated onboarding state files must not be packaged')
  }

  console.log(`[release] verified update zip ${basename(zipPath)}`)
} finally {
  rmSync(workDir, { recursive: true, force: true })
}

import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import { minimumSystemVersion } from './minimum-system-version.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const dist = resolve(process.env.DIST_DIR || join(root, 'dist'))
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))
if (lock.version !== version || lock.packages[''].version !== version) {
  throw new Error('package.json and package-lock.json versions must match')
}
const metadata = parse(readFileSync(join(dist, 'latest-mac.yml'), 'utf8'))
const zipName = `maeknote-${version}-mac.zip`
if (metadata.version !== version || metadata.path !== zipName) {
  throw new Error('Update metadata version/path does not match package.json')
}
for (const name of [zipName, 'maeknote.dmg']) {
  const entries = metadata.files?.filter((entry) => entry.url === name) ?? []
  if (entries.length !== 1) throw new Error(`Expected exactly one metadata entry for ${name}`)
  const path = join(dist, name)
  const hash = createHash('sha512').update(readFileSync(path)).digest('base64')
  if (entries[0].sha512 !== hash || entries[0].size !== statSync(path).size) {
    throw new Error(`Update metadata hash/size mismatch for ${name}`)
  }
  if (name === zipName && metadata.sha512 !== hash) {
    throw new Error('Top-level update ZIP hash does not match the asset')
  }
}
if (metadata.minimumSystemVersion !== minimumSystemVersion(join(dist, zipName))) {
  throw new Error('Update metadata does not name the oldest system that can start the app')
}
if (metadata.files.length !== 2) throw new Error('Unexpected update metadata assets')
console.log(`[release] verified update metadata for ${version}`)

import { createHash } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { minimumSystemVersion } from './minimum-system-version.mjs'

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const distDir = process.env.DIST_DIR ? resolve(process.env.DIST_DIR) : join(rootDir, 'dist')
const latestPath = join(distDir, 'latest-mac.yml')
const dmgPath = join(distDir, 'maeknote.dmg')

const dmg = readFileSync(dmgPath)
const nextSha512 = createHash('sha512').update(dmg).digest('base64')
const nextSize = String(statSync(dmgPath).size)

const lines = readFileSync(latestPath, 'utf8').split('\n')
let inDmgEntry = false
let updatedSha = false
let updatedSize = false

const nextLines = lines.map((line) => {
  if (/^\s*-\s+url:\s+maeknote\.dmg\s*$/.test(line)) {
    inDmgEntry = true
    return line
  }

  if (inDmgEntry && /^\s*-\s+url:\s+/.test(line)) {
    inDmgEntry = false
  }

  if (inDmgEntry && /^\s+sha512:\s+/.test(line)) {
    updatedSha = true
    return line.replace(/sha512:\s+.*/, `sha512: ${nextSha512}`)
  }

  if (inDmgEntry && /^\s+size:\s+/.test(line)) {
    updatedSize = true
    inDmgEntry = false
    return line.replace(/size:\s+.*/, `size: ${nextSize}`)
  }

  return line
})

if (!updatedSha || !updatedSize) {
  throw new Error(`Could not update maeknote.dmg metadata in ${latestPath}`)
}

const { version } = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8'))
const minimum = minimumSystemVersion(join(distDir, `maeknote-${version}-mac.zip`))
const feed = nextLines.filter((line) => !line.startsWith('minimumSystemVersion:')).join('\n')

writeFileSync(latestPath, `${feed.trimEnd()}\nminimumSystemVersion: ${minimum}\n`, 'utf8')
console.log(`Updated maeknote.dmg metadata and the minimum system version in ${latestPath}`)

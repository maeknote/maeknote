#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

const RELEASE_TAG = 'meeting-notes-models-v1'
const MODELS = [
  { id: 'small', fileName: 'ggml-small.bin' },
  { id: 'large-v3-turbo', fileName: 'ggml-large-v3-turbo.bin' }
]

function parseArgs(argv) {
  const args = {
    modelDir: '',
    baseUrl: '',
    out: ''
  }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (value === '--model-dir') args.modelDir = argv[++index] ?? ''
    else if (value === '--base-url') args.baseUrl = argv[++index] ?? ''
    else if (value === '--out') args.out = argv[++index] ?? ''
    else if (value === '--help') args.help = true
  }
  return args
}

function usage() {
  return [
    'Usage:',
    '  node scripts/meeting-notes-model-manifest.mjs --model-dir <dir> --base-url <release-url> --out <manifest.json>',
    '',
    'Example:',
    '  node scripts/meeting-notes-model-manifest.mjs \\',
    '    --model-dir /tmp/meeting-notes-models \\',
    '    --base-url https://github.com/maeknote/maeknote-release/releases/download/meeting-notes-models-v1 \\',
    '    --out /tmp/meeting-notes-models/meeting-notes-models.json'
  ].join('\n')
}

async function sha256File(path) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    const input = createReadStream(path)
    input.on('data', (chunk) => hash.update(chunk))
    input.on('error', reject)
    input.on('end', () => resolve(hash.digest('hex')))
  })
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help || !args.modelDir || !args.baseUrl || !args.out) {
    console.log(usage())
    process.exit(args.help ? 0 : 1)
  }

  const baseUrl = args.baseUrl.replace(/\/+$/, '')
  const models = []
  for (const model of MODELS) {
    const path = join(args.modelDir, model.fileName)
    const fileStats = await stat(path)
    if (!fileStats.isFile()) throw new Error(`${path} is not a file`)
    models.push({
      id: model.id,
      fileName: model.fileName,
      sha256: await sha256File(path),
      sizeBytes: fileStats.size,
      downloadUrl: `${baseUrl}/${encodeURIComponent(basename(model.fileName))}`
    })
  }

  const manifest = {
    version: 1,
    releaseTag: RELEASE_TAG,
    models
  }
  await mkdir(dirname(args.out), { recursive: true })
  await writeFile(args.out, `${JSON.stringify(manifest, null, 2)}\n`, 'utf-8')
  console.log(`Wrote ${args.out}`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})

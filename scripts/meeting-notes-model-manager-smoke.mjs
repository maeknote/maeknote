#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'

const repoRoot = process.cwd()
const runRoot = join(tmpdir(), `maeknote-model-manager-smoke-${process.pid}`)
const compileOut = join(runRoot, 'compiled')
const userData = join(runRoot, 'user-data')
const fixtureDir = join(runRoot, 'fixtures')
const smallBytes = Buffer.from('fake-small-model-for-manager-smoke')
const largeBytes = Buffer.from('fake-large-turbo-model-for-manager-smoke')

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function createManifest(baseUrl, checksum = sha256(smallBytes)) {
  return {
    version: 1,
    releaseTag: 'meeting-notes-models-v1',
    models: [
      {
        id: 'small',
        fileName: 'ggml-small.bin',
        sha256: checksum,
        sizeBytes: smallBytes.byteLength,
        downloadUrl: `${baseUrl}/ggml-small.bin`
      },
      {
        id: 'large-v3-turbo',
        fileName: 'ggml-large-v3-turbo.bin',
        sha256: sha256(largeBytes),
        sizeBytes: largeBytes.byteLength,
        downloadUrl: `${baseUrl}/ggml-large-v3-turbo.bin`
      }
    ]
  }
}

async function startServer() {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const baseUrl = `http://127.0.0.1:${server.address().port}`
    if (url.pathname === '/manifest-ok.json') {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify(createManifest(baseUrl)))
      return
    }
    if (url.pathname === '/manifest-bad-sha.json') {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify(createManifest(baseUrl, '0'.repeat(64))))
      return
    }
    if (url.pathname === '/manifest-missing-model.json') {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ ...createManifest(baseUrl), models: [] }))
      return
    }
    if (url.pathname === '/manifest-slow.json') {
      res.setHeader('content-type', 'application/json')
      res.end(
        JSON.stringify({
          ...createManifest(baseUrl),
          models: [
            {
              ...createManifest(baseUrl).models[0],
              downloadUrl: `${baseUrl}/slow-ggml-small.bin`
            }
          ]
        })
      )
      return
    }
    if (url.pathname === '/ggml-small.bin') {
      res.setHeader('content-length', String(smallBytes.byteLength))
      res.end(smallBytes)
      return
    }
    if (url.pathname === '/ggml-large-v3-turbo.bin') {
      res.setHeader('content-length', String(largeBytes.byteLength))
      res.end(largeBytes)
      return
    }
    if (url.pathname === '/slow-ggml-small.bin') {
      res.setHeader('content-length', String(smallBytes.byteLength))
      for (const byte of smallBytes) {
        res.write(Buffer.from([byte]))
        await delay(25)
      }
      res.end()
      return
    }
    res.statusCode = 404
    res.end('not found')
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return server
}

async function compileModelManager() {
  execFileSync(
    './node_modules/.bin/tsc',
    [
      '--module',
      'commonjs',
      '--target',
      'es2022',
      '--skipLibCheck',
      '--esModuleInterop',
      '--outDir',
      compileOut,
      '--rootDir',
      '.',
      'src/main/extensions/meeting-notes/modelManager.ts'
    ],
    { cwd: repoRoot, stdio: 'pipe' }
  )
}

async function main() {
  await rm(runRoot, { recursive: true, force: true })
  await mkdir(fixtureDir, { recursive: true })
  await writeFile(join(fixtureDir, 'ggml-small.bin'), smallBytes)
  await writeFile(join(fixtureDir, 'ggml-large-v3-turbo.bin'), largeBytes)
  await compileModelManager()

  const require = createRequire(import.meta.url)
  const previousNodePath = process.env.NODE_PATH
  process.env.NODE_PATH = join(repoRoot, 'node_modules')
  require('node:module').Module._initPaths()
  const { MeetingNotesModelManager } = require(
    join(compileOut, 'src/main/extensions/meeting-notes/modelManager.js')
  )
  if (previousNodePath === undefined) delete process.env.NODE_PATH
  else process.env.NODE_PATH = previousNodePath

  delete process.env.MAEKNOTE_WHISPER_CPP_MODEL_DIR
  const server = await startServer()
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  const events = []

  try {
    const createManager = (manifestName, extra = {}) => {
      const manager = new MeetingNotesModelManager({
        userDataPath: userData,
        resourceRoots: [],
        manifestUrl: `${baseUrl}/${manifestName}`,
        openPath: async () => '',
        ...extra
      })
      manager.on('status-changed', (status) => events.push(status.state))
      return manager
    }

    const missingManager = createManager('manifest-ok.json')
    const missing = await missingManager.getStatus('small')
    assert(missing.state === 'missing', 'small should start missing with empty userData/resources')

    const badSha = await createManager('manifest-bad-sha.json').download('small')
    assert(badSha.state === 'failed', 'bad sha download should fail')
    assert(!existsSync(join(userData, 'meeting-notes/models/ggml-small.bin')), 'bad file remained')

    const ready = await createManager('manifest-ok.json').download('small')
    assert(ready.state === 'ready', 'valid download should become ready')
    assert(ready.source === 'userData', 'valid download should live in userData')
    assert(ready.actualSha256 === sha256(smallBytes), 'ready sha should match model bytes')

    const metadata = JSON.parse(
      await readFile(join(userData, 'meeting-notes/models/models.json'), 'utf-8')
    )
    assert(metadata.models.small.sha256 === sha256(smallBytes), 'metadata sha should be recorded')

    const removed = await createManager('manifest-ok.json').remove('small')
    assert(removed.state === 'missing', 'remove should return model to missing')
    assert(!existsSync(join(userData, 'meeting-notes/models/ggml-small.bin')), 'remove left file')

    const cancelManager = createManager('manifest-slow.json')
    const downloadPromise = cancelManager.download('small')
    while (!events.includes('downloading')) await delay(10)
    const cancelled = cancelManager.cancelDownload('small')
    assert(cancelled.state === 'cancelled', 'cancel should return cancelled state')
    await downloadPromise
    await delay(50)
    assert(
      !existsSync(join(userData, 'meeting-notes/models/ggml-small.bin.download')),
      'cancel left partial download'
    )

    const retry = await createManager('manifest-ok.json').download('small')
    assert(retry.state === 'ready', 'retry after cancel should become ready')

    const fileStats = await stat(join(userData, 'meeting-notes/models/ggml-small.bin'))
    assert(fileStats.size === smallBytes.byteLength, 'ready file size should match fixture')
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        userData,
        observedStates: Array.from(new Set(events)),
        verified: [
          'missing',
          'failed',
          'downloading',
          'cancelled',
          'verifying',
          'ready',
          'removing'
        ]
      },
      null,
      2
    )
  )
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})

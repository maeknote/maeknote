import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { loadTs } from '../lib/loadTs.mjs'
import { until } from '../lib/until.mjs'

test('worker uses opt-in polling, does not follow links, reports each root and watches hidden gitignore changes', async () => {
  const original = process.parentPort
  const messages = []
  let receive
  globalThis.__maekTestWatchers = []
  process.parentPort = {
    on: (_event, cb) => {
      receive = cb
    },
    postMessage: (m) => messages.push(m)
  }
  try {
    await loadTs('src/main/workers/fileWatcherWorker.ts', {
      alias: { chokidar: resolve('tests/fixtures/fake-chokidar.mjs') }
    })
    receive({
      type: 'start',
      sessionId: 'test',
      rootPath: '/w',
      policy: {
        rootPath: '/w',
        mode: 'reduced',
        watchMode: 'polling',
        showHiddenFiles: false,
        roots: [
          { path: '/w', maxDepth: 1, kind: 'workspace-root' },
          { path: '/w/sub', maxDepth: 1, kind: 'expanded-folder' }
        ]
      }
    })
    const [root, sub] = await until(
      () => globalThis.__maekTestWatchers?.length === 2 && globalThis.__maekTestWatchers
    )
    assert.equal(root.options.usePolling, true)
    assert.equal(root.options.followSymlinks, false)
    assert.equal(root.options.interval, 2000)
    assert.equal(root.options.binaryInterval, 5000)
    assert.equal(root.options.ignored('/w/.gitignore'), false)
    assert.equal(root.options.ignored('/w/.hidden'), false)
    sub.watcher.emit('ready')
    sub.watcher.emit('error', new Error('Permission denied'))
    sub.watcher.emit('change', '/w/sub/.gitignore')
    assert.ok(messages.some((m) => m.type === 'ready' && m.rootPath === '/w/sub'))
    assert.ok(messages.some((m) => m.type === 'error' && m.rootPath === '/w/sub'))
    assert.ok(messages.some((m) => m.type === 'content-changed' && m.path === '/w/sub/.gitignore'))
    receive({ type: 'stop', sessionId: 'test' })
    await new Promise((r) => setTimeout(r, 5))
  } finally {
    process.parentPort = original
    delete globalThis.__maekTestWatchers
  }
})

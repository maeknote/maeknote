import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { loadTs } from '../lib/loadTs.mjs'

const { createImageResources, NOTE_IMAGE_LIMITS, noteImageResources } = await loadTs(
  'src/renderer/features/editor/components/image/imageResources.ts',
  { alias: { '@renderer': resolve('src/renderer') } }
)
const tick = () => new Promise((done) => setImmediate(done))

function fixture(t, limits = {}) {
  const reads = []
  const created = []
  const revoked = []
  const leases = []
  let watcher = null
  let watches = 0
  let unwatches = 0
  const service = createImageResources(
    {
      read: (path) => {
        const deferred = Promise.withResolvers()
        reads.push({ path, ...deferred })
        return deferred.promise
      },
      createUrl: (bytes, mime) => {
        const url = URL.createObjectURL(new Blob([bytes], { type: mime }))
        created.push(url)
        return url
      },
      revokeUrl: (url) => {
        revoked.push(url)
        URL.revokeObjectURL(url)
      },
      watchChanges: (callback) => {
        watches++
        watcher = callback
        return () => {
          watcher = null
          unwatches++
        }
      }
    },
    { ...NOTE_IMAGE_LIMITS, ...limits }
  )
  const acquire = (...args) => {
    const lease = service.acquire(...args)
    leases.push(lease)
    return lease
  }
  const finish = (index, size = 4, value = 1) =>
    reads[index].resolve({ bytes: new Uint8Array(size).fill(value).buffer, mime: 'image/png' })
  t.after(() => leases.forEach((lease) => lease.release()))
  return {
    ...service,
    acquire,
    finish,
    reads,
    created,
    revoked,
    changed: (path) => watcher?.(path),
    watchers: () => ({ watches, unwatches, subscribed: watcher !== null })
  }
}

test('split consumers share a Blob which remains usable until the last release', async (t) => {
  const f = fixture(t)
  const a = f.acquire('/images/a.png')
  const b = f.acquire('/images/../images/a.png')
  assert.equal(f.reads.length, 1)
  f.finish(0)
  const image = await a.ready
  assert.equal((await b.ready).url, image.url)
  a.release()
  assert.equal((await (await fetch(image.url)).arrayBuffer()).byteLength, 4)
  assert.equal(f.revoked.length, 0)
  b.release()
  await assert.rejects(fetch(image.url))
  assert.deepEqual(f.snapshot(), {
    consumers: 0,
    generations: 0,
    activeReads: 0,
    queuedReads: 0,
    sourceBytes: 0,
    decodedPixelBytes: 0
  })
})

test('closed notes release their data; reopening reads new source bytes', async (t) => {
  const f = fixture(t)
  const old = f.acquire('/images/a.png')
  f.finish(0, 4, 1)
  const oldImage = await old.ready
  old.release()
  old.release()
  const next = f.acquire('/images/a.png')
  f.finish(1, 4, 2)
  const image = await next.ready
  old.release()
  assert.notEqual(image.url, oldImage.url)
  assert.deepEqual([...new Uint8Array(await (await fetch(image.url)).arrayBuffer())], [2, 2, 2, 2])
  assert.equal(f.revoked.length, 1)
})

test('an abandoned pending read never creates a Blob or enters the cache', async (t) => {
  const f = fixture(t)
  const lease = f.acquire('/images/a.png')
  lease.release()
  await assert.rejects(lease.ready, { name: 'AbortError' })
  f.finish(0)
  await tick()
  assert.equal(f.created.length, 0)
  assert.equal(f.snapshot().sourceBytes, 0)
  assert.equal(f.snapshot().generations, 0)
  assert.equal(f.snapshot().activeReads, 0)
})

test('a late old read and repeated old release cannot replace or revoke the new generation', async (t) => {
  const f = fixture(t)
  const old = f.acquire('/images/a.png')
  f.invalidate('/images/a.png')
  old.release()
  const next = f.acquire('/images/a.png')
  f.finish(1, 4, 2)
  const image = await next.ready
  f.finish(0, 4, 1)
  await tick()
  old.release()
  assert.equal(f.created.length, 1)
  assert.equal(f.revoked.length, 0)
  assert.deepEqual([...new Uint8Array(await (await fetch(image.url)).arrayBuffer())], [2, 2, 2, 2])
})

test('replacement generations leave a live old URL valid until its consumers leave', async (t) => {
  const f = fixture(t)
  const old = f.acquire('/images/a.png')
  f.finish(0)
  const oldImage = await old.ready
  f.invalidate('/images/a.png')
  const next = f.acquire('/images/a.png')
  f.finish(1)
  const image = await next.ready
  assert.equal(f.snapshot().sourceBytes, 8)
  await fetch(oldImage.url)
  old.release()
  await assert.rejects(fetch(oldImage.url))
  await fetch(image.url)
  assert.equal(f.snapshot().sourceBytes, 4)
})

test('one existing file subscription refreshes split consumers and ends at final release', async (t) => {
  const f = fixture(t)
  let a
  let b
  const reloadA = () => {
    const old = a
    a = f.acquire('/images/a.png', reloadA)
    old.release()
  }
  const reloadB = () => {
    const old = b
    b = f.acquire('/images/a.png', reloadB)
    old.release()
  }
  a = f.acquire('/images/a.png', reloadA)
  b = f.acquire('/images/a.png', reloadB)
  f.finish(0)
  const oldImage = await a.ready
  await tick()
  f.changed('/images')
  assert.equal(f.reads.length, 2)
  f.finish(1, 4, 2)
  assert.equal((await a.ready).url, (await b.ready).url)
  await assert.rejects(fetch(oldImage.url))
  assert.deepEqual(f.watchers(), { watches: 1, unwatches: 0, subscribed: true })
  a.release()
  b.release()
  assert.deepEqual(f.watchers(), { watches: 1, unwatches: 1, subscribed: false })
})

test('read concurrency and waiting work are bounded, and closed queued images are not read', async (t) => {
  const f = fixture(t, { concurrentReads: 1, queuedReads: 1 })
  const a = f.acquire('/images/a.png')
  const b = f.acquire('/images/b.png')
  const refused = f.acquire('/images/c.png')
  await assert.rejects(refused.ready, /Too many/)
  assert.deepEqual(
    f.reads.map((read) => read.path),
    ['/images/a.png']
  )
  b.release()
  await assert.rejects(b.ready, { name: 'AbortError' })
  const d = f.acquire('/images/d.png')
  f.finish(0)
  await a.ready
  await tick()
  assert.deepEqual(
    f.reads.map((read) => read.path),
    ['/images/a.png', '/images/d.png']
  )
  f.finish(1)
  await d.ready
})

test('read failures release their slot and allow a clean retry', async (t) => {
  const f = fixture(t, { concurrentReads: 1 })
  const a = f.acquire('/images/a.png')
  const b = f.acquire('/images/b.png')
  f.reads[0].reject(new Error('File not found'))
  await assert.rejects(a.ready, /File not found/)
  a.release()
  await tick()
  f.finish(1)
  await b.ready
  const retry = f.acquire('/images/a.png')
  await tick()
  f.finish(2)
  await retry.ready
  assert.equal(f.snapshot().sourceBytes, 8)
})

test('source admission counts all live generations and rejects excess without creating a URL', async (t) => {
  const f = fixture(t, { sourceBytes: 10, imageBytes: 8 })
  const a = f.acquire('/images/a.png')
  f.finish(0, 6)
  await a.ready
  const tooLarge = f.acquire('/images/huge.png')
  f.finish(1, 9)
  await assert.rejects(tooLarge.ready, /too large/)
  tooLarge.release()
  f.invalidate('/images/a.png')
  const replacement = f.acquire('/images/a.png')
  f.finish(2, 6)
  await assert.rejects(replacement.ready, /memory limit/)
  replacement.release()
  assert.equal(f.created.length, 1)
  assert.equal(f.snapshot().sourceBytes, 6)
})

test('decoded estimates count shared sources once, enforce dimensions, and return on final release', async (t) => {
  const f = fixture(t, { imagePixels: 100, totalPixels: 150 })
  const a = f.acquire('/images/a.png')
  const shared = f.acquire('/images/a.png')
  const b = f.acquire('/images/b.png')
  f.finish(0)
  f.finish(1)
  await Promise.all([a.ready, b.ready])
  assert.equal(a.reportDimensions(10, 10), true)
  assert.equal(shared.reportDimensions(10, 10), true)
  assert.equal(b.reportDimensions(5, 10), true)
  assert.equal(b.reportDimensions(11, 5), false)
  assert.equal(f.snapshot().decodedPixelBytes, 600)
  a.release()
  assert.equal(f.snapshot().decodedPixelBytes, 600)
  shared.release()
  assert.equal(f.snapshot().decodedPixelBytes, 200)
  assert.equal(b.reportDimensions(10, 10), true)
  assert.equal(b.reportDimensions(101, 1), false)
  assert.equal(b.reportDimensions(Infinity, 1), false)
})

test('timeouts end waiting leases but retain the physical IPC slot until its read actually settles', async (t) => {
  const f = fixture(t, { concurrentReads: 1, waitTimeoutMs: 20 })
  const a = f.acquire('/images/a.png')
  const b = f.acquire('/images/b.png')
  const failures = Promise.all([
    assert.rejects(a.ready, /timed out/),
    assert.rejects(b.ready, /timed out/)
  ])
  await failures
  a.release()
  b.release()
  const c = f.acquire('/images/c.png')
  assert.equal(f.reads.length, 1)
  assert.equal(f.snapshot().activeReads, 1)
  f.finish(0)
  await tick()
  assert.equal(f.reads[1].path, '/images/c.png')
  f.finish(1)
  await c.ready
  assert.equal(f.created.length, 1)
})

test('the app adapter invalidates existing content and directory events without expanding watch scope', async (t) => {
  const previousWindow = globalThis.window
  const requests = []
  let contentChange = null
  let treeChange = null
  let subscriptions = 0
  globalThis.window = {
    api: {
      readPreviewSource: async (filePath) => {
        requests.push(filePath)
        return {
          success: true,
          bytes: new Uint8Array([requests.length]).buffer,
          mime: 'image/png'
        }
      },
      onFileContentChanged: (handler) => {
        contentChange = handler
        subscriptions++
        return () => {
          contentChange = null
          subscriptions--
        }
      },
      onFileChanges: (handler) => {
        treeChange = handler
        subscriptions++
        return () => {
          treeChange = null
          subscriptions--
        }
      }
    }
  }
  let lease
  const reload = () => {
    const previous = lease
    lease = noteImageResources.acquire('/workspace/images/a.png', reload)
    previous.release()
  }
  t.after(() => {
    lease?.release()
    globalThis.window = previousWindow
  })
  lease = noteImageResources.acquire('/workspace/images/a.png', reload)
  const first = await lease.ready
  contentChange('/workspace/images/a.png')
  const second = await lease.ready
  assert.notEqual(second.url, first.url)
  await assert.rejects(fetch(first.url))
  treeChange({ changes: [{ op: 'delete', path: '/workspace/images', isDir: true }] })
  const third = await lease.ready
  assert.notEqual(third.url, second.url)
  assert.equal(requests.length, 3)
  assert.equal(subscriptions, 2)
  lease.release()
  assert.equal(subscriptions, 0)
  assert.equal(noteImageResources.snapshot().sourceBytes, 0)
})

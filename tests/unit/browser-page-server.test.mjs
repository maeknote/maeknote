import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { tmpdir } from 'node:os'
import { request } from 'node:http'
import { loadTs } from '../lib/loadTs.mjs'

const { CustomPageHost } = await loadTs('src/main/preview/customPages/host.ts')
const { BrowserPageServers } = await loadTs('src/main/preview/customPages/browserServer.ts')
const { CustomPageGrants } = await loadTs('src/main/preview/customPages/grants.ts')
const appData = await mkdtemp(join(tmpdir(), 'maek-browser-app-data-'))
const grants = new CustomPageGrants(appData)
after(() => rm(appData, { recursive: true, force: true }))

function rawRequest(url, headers) {
  return new Promise((resolve, reject) => {
    const req = request(url, { headers }, (response) => {
      response.resume()
      resolve(response.statusCode)
    })
    req.on('error', reject)
    req.end()
  })
}

test('external page API retains versions, first-save permission, origin isolation and explicit shutdown', async () => {
  const root = await mkdtemp(join(tmpdir(), 'maek-browser-page-'))
  let prompt
  const host = new CustomPageHost({
    grants,
    notifyPermission: (_, event) => {
      if (event.status === 'pending') prompt = event
    },
    notifyGrant: () => undefined,
    getMimeType: (file) => (extname(file) === '.html' ? 'text/html' : 'text/plain'),
    assetHeaders: () => ({}),
    transformHtml: (html) => `${html}<script>embeddedOnly()</script>`,
    permissionTimeoutMs: 3000
  })
  const servers = new BrowserPageServers(host)
  try {
    await writeFile(
      join(root, 'page.html'),
      '<html><body><input value="draft"><script src="_api/page.js"></script></body></html>'
    )
    await writeFile(join(root, 'note.txt'), 'before')
    const first = await servers.open({
      root,
      entryPath: join(root, 'page.html'),
      ownerId: 1,
      writable: true
    })
    const second = await servers.open({
      root,
      entryPath: join(root, 'page.html'),
      ownerId: 2,
      writable: true
    })
    assert.notEqual(new URL(first.pageUrl).origin, new URL(second.pageUrl).origin)
    const response = await fetch(first.pageUrl)
    assert.equal(response.status, 200)
    assert.equal((await response.text()).includes('embeddedOnly'), false)
    const base = new URL('./_api/', first.pageUrl)
    const helper = await fetch(new URL('page.js', base))
    assert.match(await helper.text(), /MaekPage/)
    const doc = new URL('files/note.txt', base)
    const loaded = await fetch(doc)
    assert.equal(loaded.status, 200)
    assert.equal(await loaded.text(), 'before')
    const version = loaded.headers.get('etag')
    assert.equal(typeof version, 'string')
    const saving = fetch(doc, {
      method: 'PUT',
      headers: { origin: new URL(first.pageUrl).origin, 'content-type': 'application/json' },
      body: JSON.stringify({ baseVersion: version, content: 'after' })
    })
    for (let index = 0; index < 100 && !prompt; index++)
      await new Promise((resolve) => setTimeout(resolve, 10))
    assert.ok(prompt)
    assert.equal(prompt.mountId, first.mountId)
    await host.decide(1, prompt.requestId, true)
    assert.equal((await saving).status, 200)
    assert.equal(await readFile(join(root, 'note.txt'), 'utf8'), 'after')
    const stale = await fetch(doc, {
      method: 'PUT',
      headers: { origin: new URL(first.pageUrl).origin, 'content-type': 'application/json' },
      body: JSON.stringify({ baseVersion: version, content: 'stale' })
    })
    assert.equal(stale.status, 409)
    assert.equal((await fetch(doc, { headers: { origin: 'http://evil.invalid' } })).status, 403)
    assert.equal(await rawRequest(first.pageUrl, { host: 'evil.invalid' }), 403)
    const crossMount = new URL(first.pageUrl)
    crossMount.port = new URL(second.pageUrl).port
    assert.equal((await fetch(crossMount)).status, 404)
    servers.close(2, first.mountId)
    assert.equal((await fetch(first.pageUrl)).status, 200)
    servers.closeOwner(1)
    await assert.rejects(fetch(first.pageUrl))
    assert.equal((await fetch(second.pageUrl)).status, 200)
    servers.closeAll()
    await assert.rejects(fetch(second.pageUrl))
  } finally {
    servers.closeAll()
    await rm(root, { recursive: true, force: true })
  }
})

test('concurrent open limit and owner shutdown include in-flight browser mounts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'maek-browser-lifecycle-'))
  const host = new CustomPageHost({
    grants,
    notifyPermission: () => undefined,
    notifyGrant: () => undefined,
    getMimeType: () => 'text/html',
    assetHeaders: () => ({})
  })
  const servers = new BrowserPageServers(host)
  try {
    await writeFile(join(root, 'page.html'), '<html>Page</html>')
    const request = { root, entryPath: join(root, 'page.html'), ownerId: 10, writable: false }
    const result = await Promise.allSettled(Array.from({ length: 9 }, () => servers.open(request)))
    assert.equal(result.filter((entry) => entry.status === 'fulfilled').length, 8)
    assert.equal(result.filter((entry) => entry.status === 'rejected').length, 1)
    const page = result.find((entry) => entry.status === 'fulfilled').value
    const health = await fetch(new URL('./_api/health', page.pageUrl)).then((response) =>
      response.json()
    )
    assert.equal(health.writable, false)
    const write = await fetch(new URL('./_api/files/note.txt', page.pageUrl), {
      method: 'PUT',
      headers: { origin: new URL(page.pageUrl).origin, 'content-type': 'application/json' },
      body: JSON.stringify({ baseVersion: null, content: 'blocked' })
    })
    assert.equal(write.status, 403)
    servers.closeOwner(10)
    const opening = servers.open({ ...request, ownerId: 11 })
    servers.closeOwner(11)
    await assert.rejects(opening, /closed while opening/)
  } finally {
    servers.closeAll()
    await rm(root, { recursive: true, force: true })
  }
})

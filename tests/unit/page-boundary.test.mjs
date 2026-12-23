import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  writeFile,
  symlink,
  rm,
  realpath
} from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { loadTs } from '../lib/loadTs.mjs'
const { workspaceTarget, isSafeRelativePath, isProtectedPageFile } = await loadTs(
  'src/main/preview/customPages/paths.ts'
)
const { NoteQueryCache } = await loadTs('src/main/preview/customPages/noteQuery.ts')
const { CustomPageGrants } = await loadTs('src/main/preview/customPages/grants.ts')
const appData = await mkdtemp(join(tmpdir(), 'maek-boundary-app-data-'))
after(() => rm(appData, { recursive: true, force: true }))

test('page targets reject metadata aliases and parent links while ordinary files work', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'maek-boundary-')))
  try {
    await mkdir(join(root, '.maek'))
    await writeFile(join(root, '.maek/config.json'), '{}')
    await writeFile(join(root, 'data.json'), '{}')
    await symlink(join(root, '.maek'), join(root, 'meta'))
    await assert.rejects(workspaceTarget(root, 'meta/config.json'))
    await assert.rejects(workspaceTarget(root, '.MAEK/config.json'))
    assert.equal(await workspaceTarget(root, 'data.json'), join(root, 'data.json'))
    assert.equal(isSafeRelativePath('.MAEK/config.json'), false)
    assert.equal(isProtectedPageFile('INDEX.MAEK.JSON'), true)
    assert.equal(isProtectedPageFile('.MAEK-DATABASE.JSON'), true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('query refuses a starting symlink to external notes', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'maek-boundary-')))
  const outside = await realpath(await mkdtemp(join(tmpdir(), 'maek-external-')))
  try {
    await writeFile(join(outside, 'secret.md'), '---\nsecret: synthetic\n---\n')
    await symlink(outside, join(root, 'linked'))
    await assert.rejects(new NoteQueryCache().query(root, { from: 'linked' }))
    const { listWorkspaceMarkdown } = await loadTs('src/main/fs/markdownWalk.ts')
    await assert.rejects(
      listWorkspaceMarkdown(root, 'linked', { maxNotes: Infinity, maxEntries: Infinity })
    )
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  }
})

test('manifest requests reject a replaced parent before reading or committing any resource', async () => {
  const { CustomPageHost } = await loadTs('src/main/preview/customPages/host.ts')
  const root = await realpath(await mkdtemp(join(tmpdir(), 'maek-boundary-')))
  const events = []
  const host = new CustomPageHost({
    grants: new CustomPageGrants(appData),
    notifyPermission: (_owner, event) => events.push(event),
    notifyGrant: (_owner, event) => events.push(event),
    getMimeType: () => 'text/html',
    assetHeaders: () => ({})
  })
  try {
    await mkdir(join(root, 'data'))
    await mkdir(join(root, '.maek'))
    await writeFile(join(root, 'index.html'), '<h1>Fixture</h1>')
    await writeFile(join(root, 'safe.json'), '{}')
    await writeFile(join(root, 'data/value.json'), '{}')
    await writeFile(join(root, '.maek/value.json'), '{}')
    await writeFile(
      join(root, 'maek.page.json'),
      JSON.stringify({
        schemaVersion: 1,
        id: 'fixture',
        title: 'Fixture',
        entry: 'index.html',
        resources: {
          safe: { path: 'safe.json', format: 'json', access: 'read-write' },
          value: { path: 'data/value.json', format: 'json', access: 'read-write' }
        }
      })
    )
    const mount = await host.mount({
      root,
      entryPath: join(root, 'index.html'),
      ownerId: 1,
      writable: true
    })
    assert.equal(events.length, 0)
    const base = new URL('.', mount.pageUrl).href
    const get = await host.handle(new Request(base + '_api/resources/value'))
    assert.equal(get.status, 200)
    const version = get.headers.get('etag')
    const safe = await host.handle(new Request(base + '_api/resources/safe'))
    const safeVersion = safe.headers.get('etag')
    await rm(join(root, 'data'), { recursive: true })
    await symlink(join(root, '.maek'), join(root, 'data'))
    await assert.rejects(
      host.mount({ root, entryPath: join(root, 'index.html'), ownerId: 1, writable: true })
    )
    const put = await host.handle(
      new Request(base + '_api/resources/value', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ baseVersion: version, content: { changed: true } })
      })
    )
    assert.equal(put.status, 400)
    const denied = await host.handle(new Request(base + '_api/resources/value'))
    assert.equal(denied.status, 400)
    const response = await host.handle(
      new Request(base + '_api/transaction', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          writes: [
            { resource: 'safe', baseVersion: safeVersion, content: { changed: true } },
            { resource: 'value', baseVersion: version, content: { changed: true } }
          ]
        })
      })
    )
    assert.equal(response.status, 400)
    assert.equal(await readFile(join(root, 'safe.json'), 'utf8'), '{}')
    assert.equal(await readFile(join(root, '.maek/value.json'), 'utf8'), '{}')
    assert.deepEqual(await readdir(join(root, '.maek')), ['value.json'])
  } finally {
    host.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('query rejects hidden starts and does not reuse cached notes replaced by external links', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'maek-boundary-')))
  const outside = await realpath(await mkdtemp(join(tmpdir(), 'maek-external-')))
  const cache = new NoteQueryCache()
  try {
    await mkdir(join(root, '.hidden'))
    await writeFile(join(root, 'Note.md'), '---\nstatus: public\n---\n')
    await writeFile(join(outside, 'private.md'), '---\nstatus: private\n---\n')
    assert.equal((await cache.query(root, {})).notes.length, 1)
    assert.equal(await workspaceTarget(root, 'Note.md'), join(root, 'Note.md'))
    await assert.rejects(cache.query(root, { from: '.hidden' }))
    await rm(join(root, 'Note.md'))
    await symlink(join(outside, 'private.md'), join(root, 'Note.md'))
    assert.deepEqual((await cache.query(root, {})).notes, [])
  } finally {
    cache.clear()
    await rm(root, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  }
})

test('native case aliases cannot access metadata', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'maek-boundary-')))
  try {
    await mkdir(join(root, '.maek'))
    await writeFile(join(root, '.maek/config.json'), '{}')
    if (!(await readFile(join(root, '.MAEK/config.json')).catch(() => null))) {
      t.skip('The temporary volume is case-sensitive')
      return
    }
    await assert.rejects(workspaceTarget(root, '.MAEK/config.json'))
    assert.equal(await readFile(join(root, '.maek/config.json'), 'utf8'), '{}')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

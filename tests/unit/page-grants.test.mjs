import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  writeFile
} from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { loadTs } from '../lib/loadTs.mjs'

const { CustomPageGrants } = await loadTs('src/main/preview/customPages/grants.ts')
const { CustomPageHost } = await loadTs('src/main/preview/customPages/host.ts')
const OWNER = 1

async function fixture(run) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'maek-local-grants-')))
  const root = join(base, 'workspace')
  const appData = join(base, 'app-data')
  await mkdir(root)
  await mkdir(appData)
  await writeFile(join(root, 'index.html'), '<h1>Local page</h1>')
  await writeFile(join(root, 'data.json'), '{"value":1}')
  await writeFile(join(root, 'note.md'), '---\nstatus: active\n---\nNote')
  const grants = new CustomPageGrants(appData)
  const hosts = []
  const createHost = (store = grants) => {
    const events = []
    const host = new CustomPageHost({
      grants: store,
      permissionTimeoutMs: 1000,
      notifyPermission: (_, event) => events.push(event),
      notifyGrant: () => {},
      getMimeType: (file) => (file.endsWith('.html') ? 'text/html' : 'application/json'),
      assetHeaders: () => ({})
    })
    hosts.push(host)
    return { host, events }
  }
  const file = (workspace = root) =>
    join(
      appData,
      '.maek/custom-page-grants',
      createHash('sha256').update(workspace).digest('hex') + '.json'
    )
  try {
    await run({ base, root, appData, grants, createHost, file })
  } finally {
    hosts.forEach((host) => host.close())
    await rm(base, { recursive: true, force: true })
  }
}

const mount = (host, root, page = 'index.html') =>
  host.mount({ root, entryPath: join(root, page), ownerId: OWNER, writable: true })
const request = (host, page, path, method = 'GET', body) =>
  host.handle(
    new Request(new URL(path, page.pageUrl), {
      method,
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    })
  )
async function pending(host, page) {
  for (let i = 0; i < 100; i++) {
    const state = await host.state(OWNER, page.mountId)
    if (state.pending) return state.pending
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw Error('Permission prompt did not appear')
}
async function save(host, page, value) {
  const loaded = await request(host, page, '_api/files/data.json')
  assert.equal(loaded.status, 200)
  return request(host, page, '_api/files/data.json', 'PUT', {
    baseVersion: loaded.headers.get('etag'),
    content: { value }
  })
}
async function legacyFile(root) {
  await mkdir(join(root, '.maek'), { recursive: true })
  const content = JSON.stringify({
    version: 1,
    pages: { 'index.html': { grantedAt: 1 } },
    reads: { 'index.html': { grantedAt: 1 } }
  })
  await writeFile(join(root, '.maek/custom-page-grants.json'), content)
  return content
}

test('actual Allow decisions persist both grants and a new host restores them without prompting', async () => {
  await fixture(async ({ root, appData, createHost, file }) => {
    const legacy = await legacyFile(root)
    const { host } = createHost()
    const page = await mount(host, root)
    assert.equal(page.granted, false)
    const saving = save(host, page, 2)
    const savePrompt = await pending(host, page)
    assert.equal(savePrompt.kind, 'save')
    await host.decide(OWNER, savePrompt.requestId, true)
    assert.equal((await saving).status, 200)
    const querying = request(host, page, '_api/query', 'POST', {})
    const readPrompt = await pending(host, page)
    assert.equal(readPrompt.kind, 'read')
    await host.decide(OWNER, readPrompt.requestId, true)
    assert.equal((await querying).status, 200)
    const stored = JSON.parse(await readFile(file(), 'utf8'))
    assert.equal(stored.version, 2)
    assert.equal(stored.root, root)
    assert.deepEqual(Object.keys(stored.pages), ['index.html'])
    assert.deepEqual(Object.keys(stored.reads), ['index.html'])
    assert.ok(stored.pages['index.html'].grantedAt > 0)
    assert.equal(await readFile(join(root, '.maek/custom-page-grants.json'), 'utf8'), legacy)
    if (process.platform !== 'win32') {
      assert.equal((await stat(file())).mode & 0o777, 0o600)
      assert.equal((await stat(join(appData, '.maek/custom-page-grants'))).mode & 0o777, 0o700)
    }
    host.close()
    const restarted = createHost(new CustomPageGrants(appData))
    const restored = await mount(restarted.host, root)
    assert.equal(restored.granted, true)
    assert.equal(
      (await request(restarted.host, restored, '_api/health').then((r) => r.json())).readGranted,
      true
    )
    assert.equal((await save(restarted.host, restored, 3)).status, 200)
    assert.equal((await request(restarted.host, restored, '_api/query', 'POST', {})).status, 200)
    assert.equal(restarted.events.filter((event) => event.status === 'pending').length, 0)
    assert.deepEqual(JSON.parse(await readFile(join(root, 'data.json'), 'utf8')), { value: 3 })
  })
})

test('imported workspace records never bypass either prompt, and Deny writes no approval', async () => {
  await fixture(async ({ root, appData, createHost, grants }) => {
    await legacyFile(root)
    const { host } = createHost()
    const page = await mount(host, root)
    for (const asking of [
      () => save(host, page, 2),
      () => request(host, page, '_api/query', 'POST', {})
    ]) {
      const result = asking()
      const prompt = await pending(host, page)
      await host.decide(OWNER, prompt.requestId, false)
      assert.equal((await result).status, 403)
    }
    assert.equal(await grants.has(root, 'index.html'), false)
    assert.equal(await grants.has(root, 'index.html', 'reads'), false)
    assert.deepEqual(await readdir(join(appData, '.maek/custom-page-grants')).catch(() => []), [])
  })
})

test('approvals are isolated by device profile and canonical workspace while normal edits keep them', async () => {
  await fixture(async ({ base, root, grants }) => {
    await grants.set(root, 'index.html', true)
    await grants.set(root, 'index.html', true, 'reads')
    const copy = join(base, 'copy')
    await cp(root, copy, { recursive: true })
    assert.equal(await grants.has(copy, 'index.html'), false)
    const otherProfile = new CustomPageGrants(join(base, 'other-profile'))
    assert.equal(await otherProfile.has(root, 'index.html'), false)
    const alias = join(base, 'workspace-alias')
    await symlink(root, alias)
    assert.equal(await grants.has(alias, 'index.html'), true)
    await writeFile(join(root, 'index.html'), '<h1>Edited</h1>')
    assert.equal(await grants.has(root, 'index.html'), true)
    assert.equal(await grants.has(root, 'index.html', 'reads'), true)
  })
})

test('concurrent approvals preserve separate read/save entries and separate workspace records', async () => {
  await fixture(async ({ base, root, grants, file }) => {
    const other = join(base, 'other')
    await mkdir(other)
    await Promise.all(
      [root, other].flatMap((workspace) =>
        Array.from({ length: 12 }, (_, i) => [
          grants.set(workspace, `${i}.html`, true),
          grants.set(workspace, `${i}.html`, true, 'reads')
        ]).flat()
      )
    )
    for (const workspace of [root, other]) {
      const record = JSON.parse(await readFile(file(workspace), 'utf8'))
      assert.equal(Object.keys(record.pages).length, 12)
      assert.equal(Object.keys(record.reads).length, 12)
      assert.equal(record.root, workspace)
    }
  })
})

test('moves, deletion and locking persist for both kinds of approval', async () => {
  await fixture(async ({ root, appData, grants, createHost }) => {
    for (const kind of ['pages', 'reads']) {
      await grants.set(root, 'folder/page.html', true, kind)
      await grants.set(root, 'index.html', true, kind)
    }
    const { host } = createHost()
    await host.movePaths(root, 'folder', 'moved')
    let restored = new CustomPageGrants(appData)
    assert.equal(await restored.has(root, 'moved/page.html'), true)
    assert.equal(await restored.has(root, 'moved/page.html', 'reads'), true)
    assert.equal(await restored.has(root, 'folder/page.html'), false)
    await host.removePaths(root, ['moved'])
    assert.equal(await restored.has(root, 'moved/page.html', 'reads'), false)
    const page = await mount(host, root)
    await host.setGrant(OWNER, page.mountId, false)
    restored = new CustomPageGrants(appData)
    assert.equal(await restored.has(root, 'index.html'), false)
    assert.equal(await restored.has(root, 'index.html', 'reads'), false)
  })
})

test('corruption, unsupported versions and workspace mismatches fail closed', async () => {
  await fixture(async ({ root, appData, grants, file }) => {
    await grants.set(root, 'index.html', true)
    const valid = JSON.parse(await readFile(file(), 'utf8'))
    for (const value of [
      '{broken',
      JSON.stringify({ ...valid, version: 1 }),
      JSON.stringify({ ...valid, root: '/different' }),
      JSON.stringify({ ...valid, pages: { 'index.html': true } })
    ]) {
      await writeFile(file(), value)
      assert.equal(await grants.has(root, 'index.html'), false)
    }
    await grants.set(root, 'index.html', true)
    assert.equal(await new CustomPageGrants(appData).has(root, 'index.html'), true)
  })
})

test('failed persistence never completes an Allow or authorizes a write', async () => {
  await fixture(async ({ root, appData, grants, createHost }) => {
    await writeFile(join(appData, '.maek'), 'blocks the storage directory')
    const { host } = createHost()
    const page = await mount(host, root)
    const saving = save(host, page, 2)
    const prompt = await pending(host, page)
    await assert.rejects(host.decide(OWNER, prompt.requestId, true))
    assert.equal(await grants.has(root, 'index.html'), false)
    assert.deepEqual(JSON.parse(await readFile(join(root, 'data.json'), 'utf8')), { value: 1 })
    await host.decide(OWNER, prompt.requestId, false)
    assert.equal((await saving).status, 403)
  })
})

test('HTML cannot expose the app grant store through ancestor workspaces, aliases or direct mounts', async () => {
  await fixture(async ({ base, root, appData, grants, createHost, file }) => {
    await grants.set(root, 'index.html', true)
    const before = await readFile(file(), 'utf8')
    await writeFile(join(base, 'index.html'), '<h1>Ancestor workspace</h1>')
    const { host } = createHost()
    const page = await mount(host, base)
    const path = relative(base, file()).split(sep).join('/')
    for (const [target, method, body] of [
      [path, 'GET'],
      ['_api/files/' + path, 'GET'],
      ['_api/files/' + path, 'PUT', { baseVersion: null, content: {} }]
    ]) {
      assert.ok((await request(host, page, target, method, body)).status >= 400)
    }
    await symlink(file(), join(base, 'alias.json'))
    assert.ok((await request(host, page, 'alias.json')).status >= 400)
    assert.ok((await request(host, page, '_api/files/alias.json')).status >= 400)
    const protectedRoot = join(appData, '.maek/custom-page-grants')
    await writeFile(join(protectedRoot, 'index.html'), '<h1>Direct mount</h1>')
    await assert.rejects(mount(host, protectedRoot), (error) => error.status === 403)
    assert.equal(await readFile(file(), 'utf8'), before)
  })
})

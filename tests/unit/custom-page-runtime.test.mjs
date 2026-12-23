// HTML page runtime: contract cases shared with the web version, plus the
// app-only parts (per-page origins, IPC permission flow, self-save).
//
// Design: docs/design-docs/html-page-runtime.md

import assert from 'node:assert/strict'
import test, { after } from 'node:test'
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
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { loadTs } from '../lib/loadTs.mjs'

const { CustomPageHost, pageHost } = await loadTs('src/main/preview/customPages/host.ts')
const { CustomPageGrants } = await loadTs('src/main/preview/customPages/grants.ts')
const appData = await realpath(await mkdtemp(join(tmpdir(), 'maek-page-app-data-')))
const customPageGrants = new CustomPageGrants(appData)
after(() => rm(appData, { recursive: true, force: true }))
const grantFile = (root) =>
  join(
    appData,
    '.maek/custom-page-grants',
    createHash('sha256').update(root).digest('hex') + '.json'
  )

const FIXTURES = resolve(process.cwd(), 'tests/fixtures/custom-pages')
const contract = JSON.parse(await readFile(join(FIXTURES, 'contract.json'), 'utf8'))
const OWNER = 1

const MIME = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.mp4': 'video/mp4'
}

function createHost(options = {}) {
  const events = { permission: [], grant: [] }
  const host = new CustomPageHost({
    grants: customPageGrants,
    notifyPermission: (ownerId, event) => events.permission.push({ ownerId, ...event }),
    notifyGrant: (ownerId, event) => events.grant.push({ ownerId, ...event }),
    getMimeType: (file) => MIME[file.slice(file.lastIndexOf('.')).toLowerCase()] ?? null,
    assetHeaders: () => ({ 'content-security-policy': "default-src 'self'" }),
    ...options
  })
  return { host, events }
}

async function freshWorkspace() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'maek-page-contract-')))
  await cp(join(FIXTURES, 'workspace'), root, { recursive: true })
  return root
}

function encodePath(path) {
  return path.split('/').map(encodeURIComponent).join('/')
}

/** Sends a page request the way the iframe would. */
function pageRequest(host, mounted, method, path, body, headers = {}) {
  const url = new URL(mounted.pageUrl)
  const target = `maek-preview://${url.host}/_pages/${mounted.mountId}/${encodePath(path)}`
  return host.handle(
    new Request(target, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
  )
}

function substitute(value, saved) {
  if (typeof value === 'string' && value.startsWith('$')) {
    assert.ok(value.slice(1) in saved, `no saved value named ${value}`)
    return saved[value.slice(1)]
  }
  if (Array.isArray(value)) return value.map((item) => substitute(item, saved))
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, substitute(v, saved)]))
  return value
}

async function applySetup(root, setup = []) {
  for (const step of setup) {
    if (step.grant) await customPageGrants.set(root, step.grant, true)
    if (step.write) {
      await mkdir(join(root, step.write.path, '..'), { recursive: true })
      await writeFile(join(root, step.write.path), step.write.text)
    }
    if (step.symlink) await symlink(step.symlink.target, join(root, step.symlink.path))
  }
}

async function exists(path) {
  return stat(path).then(
    () => true,
    () => false
  )
}

for (const testCase of contract.cases) {
  test(`contract: ${testCase.name}`, async () => {
    const root = await freshWorkspace()
    const { host } = createHost()
    try {
      await applySetup(root, testCase.setup)
      let mounted
      try {
        mounted = await host.mount({
          root,
          entryPath: join(root, testCase.mount),
          ownerId: OWNER,
          writable: true
        })
      } catch (error) {
        assert.ok(testCase.mountError, `mount failed: ${error.message}`)
        assert.equal(error.code, testCase.mountError)
        return
      }
      assert.equal(testCase.mountError, undefined, 'expected the mount to fail')
      if (testCase.mountResult) {
        for (const [key, value] of Object.entries(testCase.mountResult))
          assert.deepEqual(mounted[key], value, `mount ${key}`)
      }

      const saved = {}
      for (const [index, step] of (testCase.steps ?? []).entries()) {
        const label = `step ${index + 1}: ${step.request.method} ${step.request.path}`
        const body = substitute(step.request.body, saved)
        const response = await pageRequest(
          host,
          mounted,
          step.request.method,
          step.request.path,
          body
        )
        const text = await response.text()
        const expect = step.expect
        assert.equal(response.status, expect.status, `${label} → ${text}`)
        const json = (() => {
          try {
            return JSON.parse(text)
          } catch {
            return undefined
          }
        })()
        if (expect.error) assert.equal(json?.error, expect.error, label)
        if (expect.reason) assert.equal(json?.reason, expect.reason, label)
        if (expect.json !== undefined) assert.deepEqual(json, expect.json, label)
        if (expect.jsonContains)
          for (const [key, value] of Object.entries(expect.jsonContains))
            assert.deepEqual(json?.[key], value, `${label} ${key}`)
        if (expect.body !== undefined) assert.equal(text, expect.body, label)
        if (expect.bodyContains) assert.ok(text.includes(expect.bodyContains), label)
        if (expect.contentType)
          assert.ok(response.headers.get('content-type')?.includes(expect.contentType), label)
        if (expect.etag) assert.match(response.headers.get('etag') ?? '', /^"sha256-[0-9a-f]{64}"$/)
        if (expect.versionKeys) assert.deepEqual(Object.keys(json.versions), expect.versionKeys)
        for (const [name, source] of Object.entries(expect.save ?? {})) {
          saved[name] =
            source === 'etag'
              ? response.headers.get('etag')
              : json.versions[source.slice('versions.'.length)]
          assert.ok(saved[name], `${label}: nothing to save as ${name}`)
        }
        for (const [file, content] of Object.entries(step.files ?? {}))
          assert.equal(await readFile(join(root, file), 'utf8'), content, `${label} ${file}`)
        for (const file of step.absent ?? [])
          assert.equal(await exists(join(root, file)), false, `${label} ${file} should not exist`)
        for (const [folder, count] of Object.entries(step.backups ?? {}))
          assert.equal((await readdir(join(root, folder))).length, count, `${label} ${folder}`)
      }
    } finally {
      host.close()
      await rm(root, { recursive: true, force: true })
    }
  })
}

// ---------------------------------------------------------------------------
// App-only behavior
// ---------------------------------------------------------------------------

async function withHost(run, options) {
  const root = await freshWorkspace()
  const { host, events } = createHost(options)
  const mount = (page, extra = {}) =>
    host.mount({ root, entryPath: join(root, page), ownerId: OWNER, writable: true, ...extra })
  try {
    await run({ root, host, events, mount })
  } finally {
    host.close()
    await rm(root, { recursive: true, force: true })
  }
}

async function waitForPending(host, mountId) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const state = await host.state(OWNER, mountId)
    if (state.pending) return state.pending
    await new Promise((resolveWait) => setTimeout(resolveWait, 5))
  }
  throw new Error('The save never asked for permission')
}

const readGrants = async (root) =>
  Object.keys(JSON.parse(await readFile(grantFile(root), 'utf8')).pages)

test('each page gets a stable origin of its own', async () => {
  await withHost(async ({ root, host, mount }) => {
    const first = await mount('app/index.html')
    const again = await mount('app/index.html')
    const other = await mount('tracker/other.html')
    const firstHost = new URL(first.pageUrl).host
    assert.equal(firstHost, new URL(again.pageUrl).host)
    assert.notEqual(firstHost, new URL(other.pageUrl).host)
    assert.notEqual(first.mountId, again.mountId)
    const expected =
      'p-' + createHash('sha256').update(`${root}\0app/index.html`).digest('hex').slice(0, 32)
    assert.equal(firstHost, expected)
    assert.equal(pageHost(root, 'app/index.html'), expected)
    assert.match(
      first.pageUrl,
      /^maek-preview:\/\/p-[0-9a-f]{32}\/_pages\/[\w-]{32}\/app\/index\.html$/
    )

    // A mount answers only on its own page origin.
    const wrongHost = await host.handle(
      new Request(
        `maek-preview://${new URL(other.pageUrl).host}/_pages/${first.mountId}/app/index.html`
      )
    )
    assert.equal(wrongHost.status, 403)
    const unknown = await host.handle(
      new Request(`maek-preview://${firstHost}/_pages/${'x'.repeat(32)}/app/index.html`)
    )
    assert.equal((await unknown.json()).error, 'mount_not_found')
  })
})

test('saves from another origin are refused', async () => {
  await withHost(async ({ root, host, mount }) => {
    await customPageGrants.set(root, 'app/index.html', true)
    const mounted = await mount('app/index.html')
    const read = await pageRequest(host, mounted, 'GET', 'app/_api/files/data.json')
    const body = { baseVersion: read.headers.get('etag'), content: { count: 5 } }
    const foreign = await pageRequest(host, mounted, 'PUT', 'app/_api/files/data.json', body, {
      origin: 'maek-preview://p-00000000000000000000000000000000'
    })
    assert.equal(foreign.status, 403)
    const crossSite = await pageRequest(host, mounted, 'PUT', 'app/_api/files/data.json', body, {
      'sec-fetch-site': 'cross-site'
    })
    assert.equal(crossSite.status, 403)
    const own = await pageRequest(host, mounted, 'PUT', 'app/_api/files/data.json', body, {
      origin: `maek-preview://${new URL(mounted.pageUrl).host}`,
      'sec-fetch-site': 'same-origin'
    })
    assert.equal(own.status, 200)
  })
})

test('the first save waits for the user and only the owning window can answer', async () => {
  await withHost(async ({ root, host, events, mount }) => {
    const mounted = await mount('app/index.html')
    const read = await pageRequest(host, mounted, 'GET', 'app/_api/files/data.json')
    const saving = pageRequest(host, mounted, 'PUT', 'app/_api/files/data.json', {
      baseVersion: read.headers.get('etag'),
      content: { count: 2 }
    })
    const pending = await waitForPending(host, mounted.mountId)
    assert.deepEqual(
      { page: pending.page, scope: pending.scope, files: pending.files },
      { page: 'app/index.html', scope: 'app', files: ['app/data.json'] }
    )
    assert.equal(events.permission.at(-1).status, 'pending')
    assert.equal(events.permission.at(-1).ownerId, OWNER)
    assert.equal(await readFile(join(root, 'app/data.json'), 'utf8'), '{"count":1}\n')

    await assert.rejects(host.decide(2, pending.requestId, true), { code: 'not_found' })
    await host.decide(OWNER, pending.requestId, true)
    const saved = await saving
    assert.equal(saved.status, 200)
    assert.equal(await readFile(join(root, 'app/data.json'), 'utf8'), '{\n  "count": 2\n}\n')
    assert.deepEqual(await readGrants(root), ['app/index.html'])
    assert.equal(events.permission.at(-1).status, 'closed')
    assert.deepEqual(
      events.grant.map(({ page, granted }) => ({ page, granted })),
      [{ page: 'app/index.html', granted: true }]
    )

    // Grants survive a new mount (an app restart).
    assert.equal((await mount('app/index.html')).granted, true)
  })
})

test('a denial sticks to the mount until the toolbar allows saving', async () => {
  await withHost(async ({ root, host, mount }) => {
    const mounted = await mount('app/index.html')
    const version = (
      await pageRequest(host, mounted, 'GET', 'app/_api/files/data.json')
    ).headers.get('etag')
    const save = () =>
      pageRequest(host, mounted, 'PUT', 'app/_api/files/data.json', {
        baseVersion: version,
        content: { count: 9 }
      })

    const first = save()
    const asked = await waitForPending(host, mounted.mountId)
    await host.decide(OWNER, asked.requestId, false)
    assert.equal((await (await first).json()).error, 'permission_denied')
    assert.equal((await (await save()).json()).error, 'permission_denied')
    assert.deepEqual(
      { granted: (await host.state(OWNER, mounted.mountId)).granted, pending: null },
      { granted: false, pending: null }
    )
    assert.equal(await readFile(join(root, 'app/data.json'), 'utf8'), '{"count":1}\n')

    await host.setGrant(OWNER, mounted.mountId, true)
    assert.equal((await save()).status, 200)

    await host.setGrant(OWNER, mounted.mountId, false)
    assert.equal((await mount('app/index.html')).granted, false)
  })
})

test('one allow releases every waiting panel of the same page', async () => {
  await withHost(async ({ root, host, mount }) => {
    const left = await mount('app/index.html')
    const right = await mount('app/index.html')
    const version = (
      await pageRequest(host, left, 'GET', 'app/_api/files/sub/notes.md')
    ).headers.get('etag')
    const leftSave = pageRequest(host, left, 'PUT', 'app/_api/files/sub/notes.md', {
      baseVersion: version,
      content: '# Left\n'
    })
    const rightSave = pageRequest(host, right, 'PUT', 'app/_api/files/data.json', {
      baseVersion: (await pageRequest(host, right, 'GET', 'app/_api/files/data.json')).headers.get(
        'etag'
      ),
      content: { count: 3 }
    })
    const asked = await waitForPending(host, left.mountId)
    await waitForPending(host, right.mountId)
    await host.decide(OWNER, asked.requestId, true)
    assert.equal((await leftSave).status, 200)
    assert.equal((await rightSave).status, 200)
    assert.equal(await readFile(join(root, 'app/sub/notes.md'), 'utf8'), '# Left\n')
  })
})

test('unanswered saves end on timeout and when the page closes', async (t) => {
  // The host's own timer lets the process exit, so nothing else would keep the test waiting.
  const alive = setInterval(() => {}, 1000)
  t.after(() => clearInterval(alive))
  await withHost(
    async ({ root, host, mount }) => {
      const mounted = await mount('app/index.html')
      const version = (
        await pageRequest(host, mounted, 'GET', 'app/_api/files/data.json')
      ).headers.get('etag')
      const save = () =>
        pageRequest(host, mounted, 'PUT', 'app/_api/files/data.json', {
          baseVersion: version,
          content: { count: 5 }
        })
      assert.equal((await (await save()).json()).error, 'permission_denied')
      const waiting = save()
      await waitForPending(host, mounted.mountId)
      host.unmount(OWNER, mounted.mountId)
      assert.equal((await (await waiting).json()).error, 'permission_denied')
      assert.equal(await readFile(join(root, 'app/data.json'), 'utf8'), '{"count":1}\n')
    },
    { permissionTimeoutMs: 30 }
  )
})

test('pages outside a workspace are view-only', async () => {
  await withHost(async ({ root, host }) => {
    const mounted = await host.mount({
      root: join(root, 'app'),
      entryPath: join(root, 'app/index.html'),
      ownerId: OWNER,
      writable: false
    })
    assert.equal(mounted.writable, false)
    assert.equal(mounted.granted, false)
    const health = await (await pageRequest(host, mounted, 'GET', 'index.html')).text()
    assert.ok(health.includes('Free'))
    const version = (await pageRequest(host, mounted, 'GET', '_api/files/data.json')).headers.get(
      'etag'
    )
    const response = await pageRequest(host, mounted, 'PUT', '_api/files/data.json', {
      baseVersion: version,
      content: {}
    })
    assert.equal((await response.json()).error, 'read_only')
    await assert.rejects(host.setGrant(OWNER, mounted.mountId, true))
  })
})

test('grants follow in-app moves and disappear with deleted pages', async () => {
  await withHost(async ({ root, host }) => {
    await customPageGrants.set(root, 'app/index.html', true)
    await customPageGrants.set(root, 'other/a.html', true)
    await host.movePaths(root, 'app', 'moved')
    assert.deepEqual((await readGrants(root)).sort(), ['moved/index.html', 'other/a.html'])
    await host.movePaths(root, 'moved/index.html', 'moved/page.html')
    assert.deepEqual((await readGrants(root)).sort(), ['moved/page.html', 'other/a.html'])
    await host.removePaths(root, ['moved'])
    assert.deepEqual(await readGrants(root), ['other/a.html'])
    // Workspace records from another source are never imported as app approvals.
    const file = join(root, '.maek/custom-page-grants.json')
    await mkdir(join(root, '.maek'), { recursive: true })
    await writeFile(
      file,
      JSON.stringify({ version: 1, pages: { 'tracker/other.html': { grantedAt: 1 } } })
    )
    assert.equal(await customPageGrants.has(root, 'tracker/other.html'), false)
    assert.deepEqual(await readGrants(root), ['other/a.html'])
  })
})

test('the app learns which page versions the page saved itself', async () => {
  await withHost(async ({ root, host, mount }) => {
    await customPageGrants.set(root, 'app/index.html', true)
    const mounted = await mount('app/index.html')
    const pagePath = join(root, 'app/index.html')
    assert.equal(await host.isSelfSave(OWNER, pagePath), false)
    const current = await pageRequest(host, mounted, 'GET', 'app/_api/files/index.html')
    const next = '<h1>Saved by itself</h1>'
    const saved = await pageRequest(host, mounted, 'PUT', 'app/_api/files/index.html', {
      baseVersion: current.headers.get('etag'),
      content: next
    })
    assert.equal(saved.status, 200)
    assert.equal(await host.isSelfSave(OWNER, pagePath), true)
    assert.equal(await host.isSelfSave(2, pagePath), false)
    // An edit from another app is not a self-save.
    await writeFile(pagePath, '<h1>Edited elsewhere</h1>')
    assert.equal(await host.isSelfSave(OWNER, pagePath), false)
  })
})

test('mounts reject pages in _api folders and .maek, and serve the helper anywhere', async () => {
  await withHost(async ({ root, host, mount }) => {
    await mkdir(join(root, 'app/_api'))
    await writeFile(join(root, 'app/_api/x.html'), '<h1>x</h1>')
    await assert.rejects(mount('app/_api/x.html'), { code: 'bad_request' })
    await mkdir(join(root, '.maek'), { recursive: true })
    await writeFile(join(root, '.maek/x.html'), '<h1>x</h1>')
    await assert.rejects(mount('.maek/x.html'), { code: 'bad_request' })

    const mounted = await mount('app/index.html')
    const helper = await pageRequest(host, mounted, 'GET', 'app/sub/_api/page.js')
    assert.equal(helper.status, 200)
    assert.match(helper.headers.get('content-type'), /javascript/)
    // A symlink inside the workspace cannot expose .maek through assets.
    await writeFile(join(root, '.maek/secret.json'), '{}')
    await symlink(join(root, '.maek'), join(root, 'app/meta'))
    assert.equal((await pageRequest(host, mounted, 'GET', 'app/meta/secret.json')).status, 404)
  })
})

test('the page helper saves, reports conflicts and creates files through the API', async () => {
  const { runInNewContext } = await import('node:vm')
  await withHost(async ({ root, host, mount }) => {
    await customPageGrants.set(root, 'app/index.html', true)
    const mounted = await mount('app/index.html')
    const scriptUrl = new URL('_api/page.js', mounted.pageUrl).href
    const origin = `maek-preview://${new URL(mounted.pageUrl).host}`
    const helper = await (await host.handle(new Request(scriptUrl))).text()
    const listeners = {}
    const window = {
      addEventListener: (type, listener) => (listeners[type] = listener),
      fetch: (url, init = {}) =>
        host.handle(
          new Request(new URL(url, mounted.pageUrl), {
            ...init,
            headers: { ...init.headers, origin, 'sec-fetch-site': 'same-origin' }
          })
        )
    }
    const context = {
      window,
      document: { currentScript: { src: scriptUrl } },
      location: { href: mounted.pageUrl },
      fetch: window.fetch,
      URL,
      console
    }
    runInNewContext(helper, context)
    const MaekPage = window.MaekPage
    const page = await MaekPage.connect()
    assert.equal(page.mode, 'free')
    assert.equal(page.granted, true)

    const statuses = []
    page.on('status', (event) => statuses.push(event.state))
    const data = await page.json('data.json')
    assert.equal(data.value.count, 1)
    data.value.count = 2
    await data.save()
    assert.equal(await readFile(join(root, 'app/data.json'), 'utf8'), '{\n  "count": 2\n}\n')

    const stale = await page.json('data.json')
    data.value.count = 3
    await data.save()
    stale.value.count = 99
    const error = await stale.save().catch((caught) => caught)
    assert.ok(error instanceof MaekPage.Conflict)
    await error.latest()
    assert.equal(stale.value.count, 3)

    const table = await page.text('table.csv')
    table.value = table.value.replace('100', '50')
    const notes = await page.text('sub/notes.md')
    notes.value = '# Both\n'
    await page.saveAll([table, notes])
    assert.equal(await readFile(join(root, 'app/sub/notes.md'), 'utf8'), '# Both\n')
    assert.ok((await readFile(join(root, 'app/table.csv'), 'utf8')).includes('윤,50'))

    await page.create('sub/log.json', { done: true })
    assert.equal(await readFile(join(root, 'app/sub/log.json'), 'utf8'), '{\n  "done": true\n}\n')
    const outside = await page.create('../other/z.json', {}).catch((caught) => caught)
    assert.ok(outside instanceof MaekPage.OutOfScope)
    const format = await page.text('script.js').catch((caught) => caught)
    assert.ok(format instanceof MaekPage.UnsupportedFormat)
    assert.deepEqual(statuses.slice(0, 2), ['saving', 'saved'])
    assert.ok(statuses.includes('error'))
  })
})

test('the app can tell whether a page ever loaded the page API helper', async () => {
  await withHost(async ({ host, mount }) => {
    const mounted = await mount('app/index.html')
    const before = await host.state(OWNER, mounted.mountId)
    assert.equal(before.pageApiRequested, false)

    // A health check alone is not the helper; only `_api/page.js` counts.
    await pageRequest(host, mounted, 'GET', 'app/_api/health')
    assert.equal((await host.state(OWNER, mounted.mountId)).pageApiRequested, false)

    await pageRequest(host, mounted, 'GET', 'app/_api/page.js')
    assert.equal((await host.state(OWNER, mounted.mountId)).pageApiRequested, true)

    // Each mount starts fresh.
    const other = await mount('app/index.html')
    assert.equal((await host.state(OWNER, other.mountId)).pageApiRequested, false)
  })
})

// ---------------------------------------------------------------- notes query

const { runQuery, normalizeFrom, noteQueryInput } = await loadTs(
  'src/main/preview/customPages/noteQuery.ts'
)

async function writeNotes(root) {
  const files = {
    'projects/a.md':
      '---\nstatus: active\ndue: 2026-11-10\ntags: [q4, work]\nrating: 5\n---\n# A\n',
    'projects/sub/b.md': '---\nstatus: done\ndue: 2026-11-01\ntags: [home]\nrating: 10\n---\nB\n',
    '한글/메모.md': '---\nstatus: active\n---\n본문\n',
    'notes/plain.md': '# No frontmatter\n',
    'node_modules/pkg/skip.md': '---\nstatus: active\n---\n',
    '.hidden/skip.md': '---\nstatus: active\n---\n',
    '.maek/skip.md': '---\nstatus: active\n---\n'
  }
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true })
    await writeFile(join(root, path), content)
  }
  // A symlinked folder that points outside the workspace is never followed.
  const outside = await mkdtemp(join(tmpdir(), 'maek-outside-'))
  await writeFile(join(outside, 'secret.md'), '---\nstatus: active\n---\n')
  await symlink(outside, join(root, 'linked'))
  return outside
}

test('page media streams an open-ended byte range from the workspace', async () => {
  const root = await freshWorkspace()
  const { host } = createHost()
  try {
    const clip = Buffer.from('sample video bytes')
    await writeFile(join(root, 'app/clip.mp4'), clip)
    const mounted = await host.mount({
      root,
      entryPath: join(root, 'app/index.html'),
      ownerId: OWNER
    })
    const response = await pageRequest(host, mounted, 'GET', 'app/clip.mp4', undefined, {
      range: 'bytes=0-'
    })
    assert.equal(response.status, 206)
    assert.equal(response.headers.get('content-type'), 'video/mp4')
    assert.equal(response.headers.get('content-range'), `bytes 0-${clip.length - 1}/${clip.length}`)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), clip)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

const query = (host, mounted, body) => pageRequest(host, mounted, 'POST', 'app/_api/query', body)

test('a notes query asks once, then returns frontmatter from the whole workspace', async () => {
  await withHost(async ({ root, host, events, mount }) => {
    const outside = await writeNotes(root)
    try {
      const mounted = await mount('app/index.html')
      const asking = query(host, mounted, { where: { status: 'active' } })
      const pending = await waitForPending(host, mounted.mountId)
      assert.equal(pending.kind, 'read')
      assert.deepEqual(pending.files, [])
      await host.decide(OWNER, pending.requestId, true)
      const first = await asking
      assert.equal(first.status, 200)
      const body = await first.json()
      assert.deepEqual(
        body.notes.map((note) => note.path),
        ['projects/a.md', '한글/메모.md']
      )
      const a = body.notes[0]
      assert.equal(a.title, 'a')
      assert.equal(a.frontmatter.due, '2026-11-10') // YAML date as a plain string
      assert.deepEqual(a.frontmatter.tags, ['q4', 'work'])
      assert.equal(body.scanned, 3) // notes without frontmatter, skipped and linked folders excluded
      assert.equal(body.keys[0].key, 'status')
      // A read grant is not a save grant, and it does not announce a save grant.
      const grants = JSON.parse(await readFile(grantFile(root), 'utf8'))
      assert.deepEqual(Object.keys(grants.reads), ['app/index.html'])
      assert.deepEqual(Object.keys(grants.pages), [])
      assert.equal(events.grant.length, 0)

      // Later queries do not ask again.
      const sorted = await (
        await query(host, mounted, {
          where: { due: { exists: true } },
          sort: [{ key: 'due', dir: 'desc' }]
        })
      ).json()
      assert.deepEqual(
        sorted.notes.map((note) => note.path),
        ['projects/a.md', 'projects/sub/b.md']
      )
      assert.equal(events.permission.filter((e) => e.status === 'pending').length, 1)

      const scoped = await (await query(host, mounted, { from: 'projects/sub' })).json()
      assert.deepEqual(
        scoped.notes.map((note) => note.path),
        ['projects/sub/b.md']
      )

      assert.equal((await query(host, mounted, { from: '../' })).status, 400)
      assert.equal((await query(host, mounted, { from: '.maek' })).status, 400)
      assert.equal((await query(host, mounted, { from: 'missing' })).status, 404)
      assert.equal((await query(host, mounted, { bogus: 1 })).status, 400)

      const health = await (await pageRequest(host, mounted, 'GET', 'app/_api/health')).json()
      assert.equal(health.readGranted, true)
      assert.equal(health.granted, false)
    } finally {
      await rm(outside, { recursive: true, force: true })
    }
  })
})

test('query results follow edits and deletes on disk', async () => {
  await withHost(async ({ root, host, mount }) => {
    const outside = await writeNotes(root)
    try {
      await customPageGrants.set(root, 'app/index.html', true, 'reads')
      const mounted = await mount('app/index.html')
      const before = await (await query(host, mounted, { where: { status: 'active' } })).json()
      assert.equal(before.total, 2)
      await writeFile(
        join(root, 'projects/sub/b.md'),
        '---\nstatus: active\nnote: longer now\n---\n'
      )
      await rm(join(root, '한글/메모.md'))
      const after = await (await query(host, mounted, { where: { status: 'active' } })).json()
      assert.deepEqual(
        after.notes.map((note) => note.path),
        ['projects/a.md', 'projects/sub/b.md']
      )
    } finally {
      await rm(outside, { recursive: true, force: true })
    }
  })
})

test('a denied query sticks to the mount; locking a page takes back its read grant', async () => {
  await withHost(async ({ root, host, mount }) => {
    const mounted = await mount('app/index.html')
    const asking = query(host, mounted, {})
    const pending = await waitForPending(host, mounted.mountId)
    await host.decide(OWNER, pending.requestId, false)
    assert.equal((await asking).status, 403)
    // Asked once per mount: the next query fails without a prompt.
    assert.equal((await query(host, mounted, {})).status, 403)
    assert.equal((await host.state(OWNER, mounted.mountId)).pending, null)

    await customPageGrants.set(root, 'app/index.html', true, 'reads')
    await host.setGrant(OWNER, mounted.mountId, true)
    await host.setGrant(OWNER, mounted.mountId, false)
    assert.equal(await customPageGrants.has(root, 'app/index.html', 'reads'), false)
  })
})

test('pages outside a workspace cannot query notes', async () => {
  await withHost(async ({ host, mount }) => {
    const mounted = await mount('app/index.html', { writable: false })
    const response = await query(host, mounted, {})
    assert.equal(response.status, 403)
    assert.equal((await response.json()).error, 'read_only')
  })
})

test('query conditions: lists, ranges, missing values and file fields', () => {
  const note = (path, frontmatter) => ({
    path,
    title: path.split('/').pop().replace(/\.md$/, ''),
    mtime: '2026-11-04T00:00:00.000Z',
    frontmatter
  })
  const all = [
    note('a/one.md', { tags: ['x', 'y'], rating: 5, due: '2026-11-10', owner: 'Mina Kim' }),
    note('a/two.md', { tags: ['y'], rating: 10, due: '2026-11-01' }),
    note('b/three.md', { rating: '7' })
  ]
  const paths = (where, sort) => runQuery(all, { where, sort }).notes.map((n) => n.path)
  assert.deepEqual(paths({ tags: 'x' }), ['a/one.md'])
  assert.deepEqual(paths({ tags: { has: 'y' } }), ['a/one.md', 'a/two.md'])
  assert.deepEqual(paths({ rating: { gt: 6 } }), ['a/two.md', 'b/three.md']) // "7" compares as 7
  assert.deepEqual(paths({ due: { gte: '2026-11-05' } }), ['a/one.md'])
  assert.deepEqual(paths({ due: null }), ['b/three.md'])
  assert.deepEqual(paths({ owner: { contains: 'kim' } }), ['a/one.md'])
  // words: every word, any order; on a list, any item per word; empty means no filter
  assert.deepEqual(paths({ owner: { words: 'kim mina' } }), ['a/one.md'])
  assert.deepEqual(paths({ owner: { words: 'mina lee' } }), [])
  assert.deepEqual(paths({ tags: { words: 'y x' } }), ['a/one.md'])
  assert.deepEqual(paths({ 'file.path': { words: 'one a/' } }), ['a/one.md'])
  assert.deepEqual(paths({ owner: { words: '  ' } }), ['a/one.md', 'a/two.md', 'b/three.md'])
  assert.equal(noteQueryInput.safeParse({ where: { owner: { words: 'kim' } } }).success, true)
  assert.equal(noteQueryInput.safeParse({ where: { owner: { words: 5 } } }).success, false)
  assert.deepEqual(paths({ 'file.folder': 'a' }), ['a/one.md', 'a/two.md'])
  assert.deepEqual(paths({ 'file.path': { startsWith: 'b/' } }), ['b/three.md'])
  assert.deepEqual(paths({ rating: { in: [5, 10] } }), ['a/one.md', 'a/two.md'])
  assert.deepEqual(paths(undefined, [{ key: 'due', dir: 'asc' }]), [
    'a/two.md',
    'a/one.md',
    'b/three.md' // missing values last
  ])
  assert.deepEqual(paths(undefined, [{ key: 'rating', dir: 'desc' }]), [
    'a/two.md',
    'b/three.md',
    'a/one.md'
  ])
  assert.equal(runQuery(all, { limit: 1 }).total, 3)
  assert.equal(normalizeFrom('./projects/'), 'projects')
  assert.throws(() => normalizeFrom('a/../../x'))
})

// ---------------------------------------------------------------- links, graph, open

function linksRequest(host, mounted, path) {
  const url = new URL(mounted.pageUrl)
  return host.handle(
    new Request(
      `maek-preview://${url.host}/_pages/${mounted.mountId}/app/_api/links?path=${encodeURIComponent(path)}`
    )
  )
}
const graphRequest = (host, mounted, body) =>
  pageRequest(host, mounted, 'POST', 'app/_api/link-graph', body)
const openRequest = (host, mounted, body) =>
  pageRequest(host, mounted, 'POST', 'app/_api/open', body)

function fakeLinks(calls) {
  return {
    noteLinks: async (root, path) => {
      calls.push(['links', path])
      return { path, outgoing: [], backlinks: [{ path: 'b.md', title: 'b', snippets: [] }] }
    },
    graph: async (root, query) => {
      calls.push(['graph', query])
      return { nodes: [], edges: [], total: 0, truncated: false }
    }
  }
}

test('links and the link graph share the read grant of query()', async () => {
  const calls = []
  await withHost(
    async ({ host, events, mount }) => {
      const mounted = await mount('app/index.html')
      const asking = linksRequest(host, mounted, 'notes/a.md')
      const pending = await waitForPending(host, mounted.mountId)
      assert.equal(pending.kind, 'read')
      await host.decide(OWNER, pending.requestId, true)
      const links = await asking
      assert.equal(links.status, 200)
      assert.equal((await links.json()).backlinks[0].path, 'b.md')

      const graph = await graphRequest(host, mounted, { from: './projects/', limit: 10 })
      assert.equal(graph.status, 200)
      assert.deepEqual(calls.at(-1), ['graph', { from: 'projects', limit: 10 }])
      // Allowed once: the query does not ask again either.
      assert.equal((await query(host, mounted, {})).status, 200)
      assert.equal(events.permission.filter((e) => e.status === 'pending').length, 1)

      assert.equal((await linksRequest(host, mounted, '../outside.md')).status, 400)
      assert.equal((await linksRequest(host, mounted, '.maek/x.md')).status, 400)
      assert.equal((await linksRequest(host, mounted, '')).status, 400)
      assert.equal((await graphRequest(host, mounted, { from: '../' })).status, 400)
      assert.equal((await graphRequest(host, mounted, { limit: 0 })).status, 400)
      assert.equal((await graphRequest(host, mounted, { bogus: true })).status, 400)
    },
    { links: fakeLinks(calls) }
  )
})

test('a denied read also denies links; without the index the routes are unsupported', async () => {
  await withHost(
    async ({ host, mount }) => {
      const mounted = await mount('app/index.html')
      const asking = graphRequest(host, mounted, {})
      await host.decide(OWNER, (await waitForPending(host, mounted.mountId)).requestId, false)
      assert.equal((await asking).status, 403)
      assert.equal((await linksRequest(host, mounted, 'a.md')).status, 403)
    },
    { links: fakeLinks([]) }
  )
  await withHost(async ({ host, mount }) => {
    const mounted = await mount('app/index.html')
    const response = await graphRequest(host, mounted, {})
    assert.equal(response.status, 501)
    assert.equal((await response.json()).error, 'unsupported')
  })
})

test('a page opens existing workspace files in its own window, not too fast', async () => {
  const opened = []
  await withHost(
    async ({ root, host, mount }) => {
      await mkdir(join(root, 'notes'), { recursive: true })
      await writeFile(join(root, 'notes', '한글 노트.md'), '# x\n')
      const mounted = await mount('app/index.html')
      const first = await openRequest(host, mounted, { path: 'notes/한글 노트.md', mode: 'pin' })
      assert.equal(first.status, 200)
      assert.deepEqual(opened, [[OWNER, 'notes/한글 노트.md', 'pin']])
      // No permission prompt: opening reveals nothing to the page.
      assert.equal((await host.state(OWNER, mounted.mountId)).pending, null)

      assert.equal((await openRequest(host, mounted, { path: 'notes/한글 노트.md' })).status, 429)
      await new Promise((done) => setTimeout(done, 320))
      assert.equal((await openRequest(host, mounted, { path: 'notes/missing.md' })).status, 404)
      await new Promise((done) => setTimeout(done, 320))
      assert.equal((await openRequest(host, mounted, { path: '../etc/passwd' })).status, 400)
      assert.equal((await openRequest(host, mounted, { path: '.maek/x' })).status, 400)
      assert.equal((await openRequest(host, mounted, { path: 'notes' })).status, 404)
      assert.equal(opened.length, 1)

      const viewOnly = await mount('app/index.html', { writable: false })
      assert.equal((await openRequest(host, viewOnly, { path: 'notes/한글 노트.md' })).status, 403)
    },
    { openNote: (ownerId, _root, path, mode) => opened.push([ownerId, path, mode]) }
  )
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  realpath,
  symlink,
  rm,
  readdir
} from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import ts from 'typescript'
import { loadTs } from '../lib/loadTs.mjs'

const {
  FileAuthority,
  configureProtectedPaths,
  IpcSecurity,
  revalidateRequest,
  revalidateMutation,
  IpcFilePolicy,
  appUiResponse,
  APP_UI_URL,
  isAppDocument,
  IPC_CHANNELS,
  importNoteImages,
  DeleteSnapshotStore
} = await loadTs('tests/fixtures/security-modules.ts')

async function fixture(run) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'maek-security-unit-')))
  const root = join(base, 'notes'),
    profile = join(base, 'profile'),
    outside = join(base, 'outside')
  await Promise.all([root, profile, outside].map((path) => mkdir(path)))
  configureProtectedPaths([profile])
  const files = new FileAuthority(profile, [root])
  files.registerWindow(1, root)
  files.registerWindow(2, null)
  try {
    await run({ base, root, profile, outside, files })
  } finally {
    configureProtectedPaths([])
    await rm(base, { recursive: true, force: true })
  }
}

test('workspace read/write stays available while arbitrary paths and roots remain denied', async () => {
  await fixture(async ({ root, outside, files }) => {
    await writeFile(join(root, 'note.md'), 'before')
    assert.equal(files.check(1, join(root, 'note.md')), join(root, 'note.md'))
    assert.equal(files.check(1, join(root, 'new.md'), 'write'), join(root, 'new.md'))
    assert.throws(() => files.check(1, join(outside, 'note.md')))
    assert.throws(() => files.activate(1, outside))
    assert.throws(() => files.requireRoot(outside))
    assert.throws(() => files.check(2, join(root, 'note.md')))
  })
})

test('native source grants are read/import only and bound to their window and workspace lifetime', async () => {
  await fixture(async ({ outside, root, files }) => {
    const path = join(outside, 'image.png')
    await writeFile(path, 'synthetic')
    files.approveSource(1, path)
    assert.equal(files.check(1, path, 'source'), path)
    assert.throws(() => files.check(1, path, 'write'))
    assert.throws(() => files.check(2, path, 'source'))
    files.activate(1, null)
    assert.throws(() => files.check(1, path))
    files.activate(1, root)
    assert.throws(() => files.check(1, path))
  })
})

test('approved roots and explicit file reads restore from app data, never from workspace metadata', async () => {
  await fixture(async ({ profile, root, outside, files }) => {
    const selected = join(outside, 'page.html')
    await writeFile(selected, '<h1>Selected</h1>')
    files.approveRoot(outside)
    files.approveFile(1, selected)
    const restored = new FileAuthority(profile, [])
    restored.registerWindow(1, root)
    assert.equal(restored.requireRoot(outside), outside)
    assert.equal(restored.check(1, selected), selected)
    restored.forgetRoot(outside)
    const again = new FileAuthority(profile, [])
    assert.throws(() => again.requireRoot(outside))
  })
})

test('protected app data stays blocked under an ancestor workspace and aliases, including recursive copies', async () => {
  await fixture(async ({ base, profile, root, files }) => {
    files.approveRoot(base)
    files.activate(1, base)
    await writeFile(join(profile, 'secret.json'), '{}')
    await symlink(profile, join(root, 'alias'))
    assert.throws(() => files.check(1, join(profile, 'secret.json')))
    assert.throws(() => files.check(1, join(root, 'alias/secret.json')))
    await assert.rejects(files.tree(1, base, 'source'))
    assert.equal(await readFile(join(profile, 'secret.json'), 'utf8'), '{}')
  })
})

test('workspace metadata links cannot redirect dedicated metadata operations outside their root', async () => {
  await fixture(async ({ root, outside, files }) => {
    await symlink(outside, join(root, '.maek'))
    assert.throws(() => files.requireRoot(root))
  })
})

test('note image assets stay writable, but redirected asset folders cannot escape the workspace', async () => {
  await fixture(async ({ root, outside, files }) => {
    const source = join(root, 'pixel.png')
    await writeFile(source, 'synthetic image bytes')
    const req = { notePath: join(root, 'note.md'), sources: [{ kind: 'file', filePath: source }] }
    const guard = (path, mode) => files.check(1, path, mode)
    const imported = await importNoteImages(req, guard)
    assert.equal(imported.errors.length, 0)
    assert.equal(await readFile(imported.imported[0].assetPath, 'utf8'), 'synthetic image bytes')
    await rm(join(root, '.maek-assets'), { recursive: true })
    await symlink(outside, join(root, '.maek-assets'))
    await assert.rejects(importNoteImages(req, guard))
    assert.deepEqual(await readdir(outside), [])
  })
})

test('undo restores bytes normally and denies a parent redirected outside the workspace', async () => {
  await fixture(async ({ root, outside, files }) => {
    const folder = join(root, 'folder'),
      target = join(folder, 'note.md')
    await mkdir(folder)
    await writeFile(target, 'restore me')
    const snapshots = new DeleteSnapshotStore()
    const token = await snapshots.capture(target, 1)
    const guard = (path) => files.check(1, path, 'write', true)
    await rm(target)
    await snapshots.restore(token, 1, guard)
    assert.equal(await readFile(target, 'utf8'), 'restore me')
    await rm(folder, { recursive: true })
    await symlink(outside, folder)
    await assert.rejects(snapshots.restore(token, 1, guard))
    assert.deepEqual(await readdir(outside), [])
  })
})

test('UI document policy distinguishes entry document, origin and inherited/blob URLs', () => {
  assert.equal(isAppDocument(APP_UI_URL), true)
  for (const url of [
    'file:///tmp/index.html',
    'maek-app://ui/other.html',
    'maek-app://evil/index.html',
    'blob:maek-app://ui/token',
    'about:blank',
    'http://localhost:5173/'
  ])
    assert.equal(isAppDocument(url), false)
  assert.equal(isAppDocument('http://localhost:5173/', 'http://localhost:5173/'), true)
  assert.equal(isAppDocument('http://localhost:5174/', 'http://localhost:5173/'), false)
})

test('app protocol serves legitimate assets and refuses traversal, methods and symlink escapes', async () => {
  await fixture(async ({ root, outside }) => {
    await writeFile(join(root, 'index.html'), '<h1>App</h1>')
    await writeFile(join(root, 'pdf.worker.mjs'), 'export {}')
    await writeFile(join(outside, 'private.txt'), 'synthetic')
    await symlink(join(outside, 'private.txt'), join(root, 'alias.txt'))
    const response = await appUiResponse(new Request(APP_UI_URL), root)
    assert.equal(response.status, 200)
    assert.equal(await response.text(), '<h1>App</h1>')
    const worker = await appUiResponse(new Request('maek-app://ui/pdf.worker.mjs'), root)
    assert.equal(worker.headers.get('content-type'), 'text/javascript')
    assert.equal(await worker.text(), 'export {}')
    for (const url of [
      'maek-app://evil/index.html',
      'maek-app://ui/alias.txt',
      'maek-app://ui/%2e%2e%2fprivate.txt'
    ])
      assert.ok((await appUiResponse(new Request(url), root)).status >= 400)
    assert.equal(
      (await appUiResponse(new Request(APP_UI_URL, { method: 'POST' }), root)).status,
      403
    )
  })
})

class Contents extends EventEmitter {
  id = 1
  mainFrame = { url: APP_UI_URL }
  isDestroyed() {
    return false
  }
  getURL() {
    return this.mainFrame.url
  }
}

test('IPC validates registered contents, actual document and main frame before running the handler', async () => {
  const contents = new Contents()
  const security = new IpcSecurity(APP_UI_URL, () => {})
  security.register(contents)
  const event = { sender: contents, senderFrame: contents.mainFrame }
  assert.doesNotThrow(() => security.capture(event))
  assert.throws(() => security.capture({ ...event, senderFrame: { url: APP_UI_URL } }))
  const fake = new Contents()
  assert.throws(() => security.capture({ sender: fake, senderFrame: fake.mainFrame }))
  contents.mainFrame.url = 'http://127.0.0.1/foreign.html'
  assert.throws(() => security.capture(event))
})

test('queued work revalidates document generation, and blocked attempts do not revoke a live session', async () => {
  const contents = new Contents()
  let revoked = 0
  const security = new IpcSecurity(APP_UI_URL, () => {
    revoked++
  })
  security.register(contents)
  const handlers = new Map()
  const registrar = security.registrar(
    { handle: (name, fn) => handlers.set(name, fn), on: () => {} },
    () => {},
    () => {}
  )
  let resume
  const waiting = new Promise((resolve) => {
    resume = resolve
  })
  let mutation = false
  registrar.handle('test', async (event) => {
    await waiting
    await revalidateRequest(event)
    mutation = true
  })
  const event = { sender: contents, senderFrame: contents.mainFrame }
  const pending = handlers.get('test')(event)
  await Promise.resolve()
  contents.emit('did-start-navigation', {}, 'http://evil.invalid/', false, true)
  assert.equal(revoked, 0)
  contents.emit('did-navigate')
  resume()
  await assert.rejects(pending)
  assert.equal(mutation, false)
})

test('a synchronous request is always answered, also when its handler fails after an await', async () => {
  const contents = new Contents()
  const security = new IpcSecurity(APP_UI_URL, () => {})
  security.register(contents)
  const handlers = new Map()
  const registrar = security.registrar(
    { handle: () => {}, on: (name, fn) => handlers.set(name, fn) },
    () => {},
    (_event, channel) => {
      if (channel === 'refused') throw new Error('No policy')
    }
  )
  const request = async (channel, handler) => {
    registrar.on(channel, handler)
    const event = { sender: contents, senderFrame: contents.mainFrame, returnValue: undefined }
    handlers.get(channel)(event)
    await new Promise((resolve) => setImmediate(resolve))
    return event.returnValue
  }
  const denied = { success: false, error: 'This request is not allowed' }
  assert.equal(
    await request('answered', async (event) => {
      await Promise.resolve()
      event.returnValue = 'late answer'
    }),
    'late answer'
  )
  assert.deepEqual(
    await request('failing', async () => {
      await Promise.resolve()
      throw new Error('Clipboard unavailable')
    }),
    denied
  )
  assert.deepEqual(
    await request('throwing', () => {
      throw new Error('Synchronous failure')
    }),
    denied
  )
  assert.deepEqual(await request('refused', () => assert.fail('must not run')), denied)
})

test('every registered IPC channel has an explicit policy and unknown channels fail closed', async () => {
  await fixture(async ({ files, root }) => {
    const policy = new IpcFilePolicy(files, root)
    const event = { sender: { id: 1 } }
    const entries = await readdir('src/main', { recursive: true })
    const found = new Map()
    for (const entry of entries.filter((name) => name.endsWith('.ts'))) {
      const file = join('src/main', entry)
      const source = await readFile(file, 'utf8')
      const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
      function visit(node) {
        if (
          ts.isCallExpression(node) &&
          ts.isPropertyAccessExpression(node.expression) &&
          ['handle', 'on'].includes(node.expression.name.text) &&
          node.arguments[0] &&
          ts.isPropertyAccessExpression(node.arguments[0]) &&
          node.arguments[0].expression.getText(tree) === 'IPC_CHANNELS'
        )
          found.set(IPC_CHANNELS[node.arguments[0].name.text], node.expression.name.text)
        ts.forEachChild(node, visit)
      }
      visit(tree)
    }
    assert.ok(found.size >= 110)
    for (const [channel, kind] of found) {
      try {
        if (kind === 'on') policy.sync(event, channel)
        else await policy.authorize(event, channel, [])
      } catch (error) {
        assert.notEqual(error.message, 'This IPC channel has no access policy', channel)
      }
    }
    await assert.rejects(policy.authorize(event, 'unknown:new-channel', []), /no access policy/)
  })
})

test('workspace changes invalidate queued work and responses while the context transition itself succeeds', async () => {
  await fixture(async ({ files, root }) => {
    const contents = new Contents()
    const security = new IpcSecurity(
      APP_UI_URL,
      () => {},
      (owner) => files.generation(owner)
    )
    security.register(contents)
    const handlers = new Map()
    const registrar = security.registrar(
      { handle: (name, fn) => handlers.set(name, fn), on: () => {} },
      () => {},
      () => {}
    )
    let resume
    const wait = new Promise((resolve) => {
      resume = resolve
    })
    let mutated = false
    registrar.handle('queued', async (event) => {
      await wait
      await revalidateRequest(event)
      mutated = true
    })
    registrar.handle('read', async () => {
      await wait
      return 'private result'
    })
    registrar.handle('atomic', async (event) => {
      await wait
      revalidateMutation(event)
      mutated = true
    })
    registrar.handle(IPC_CHANNELS.WINDOW_SET_WORKSPACE_CONTEXT, () => {
      files.activate(1, null)
      return { success: true }
    })
    const event = () => ({ sender: contents, senderFrame: contents.mainFrame })
    const pending = handlers.get('queued')(event())
    const reading = handlers.get('read')(event())
    const atomic = handlers.get('atomic')(event())
    await Promise.resolve()
    assert.deepEqual(await handlers.get(IPC_CHANNELS.WINDOW_SET_WORKSPACE_CONTEXT)(event()), {
      success: true
    })
    files.activate(1, root)
    resume()
    await assert.rejects(pending)
    await assert.rejects(reading)
    await assert.rejects(atomic)
    assert.equal(mutated, false)
    assert.equal(files.check(1, join(root, 'normal.md'), 'write'), join(root, 'normal.md'))
  })
})

test('product IPC registrations cannot bypass the verified registrar', async () => {
  for (const entry of (await readdir('src/main', { recursive: true })).filter((name) =>
    name.endsWith('.ts')
  )) {
    const file = join('src/main', entry)
    const source = await readFile(file, 'utf8')
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
    const rawNames = new Set()
    function visit(node) {
      if (ts.isImportDeclaration(node) && node.moduleSpecifier.text === 'electron') {
        const bindings = node.importClause?.namedBindings
        if (bindings && ts.isNamedImports(bindings))
          for (const specifier of bindings.elements) {
            if (
              (specifier.propertyName?.text ?? specifier.name.text) === 'ipcMain' &&
              !node.importClause.isTypeOnly &&
              !specifier.isTypeOnly
            ) {
              assert.equal(entry, join('security', 'appSecurity.ts'), file)
              assert.equal(specifier.name.text, 'rawIpcMain', file)
              rawNames.add(specifier.name.text)
            }
          }
        assert.ok(
          !bindings || !ts.isNamespaceImport(bindings),
          'Use named Electron imports: ' + file
        )
      }
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        rawNames.has(node.expression.expression.getText(tree))
      )
        assert.ok(
          !['on', 'handle', 'once', 'addListener'].includes(node.expression.name.text),
          'Raw IPC registration: ' + file
        )
      ts.forEachChild(node, visit)
    }
    visit(tree)
  }
})

test('stat batches authorize workspace reads and reject outside paths and oversized requests', async () => {
  await fixture(async ({ files, root, outside }) => {
    const policy = new IpcFilePolicy(files, root)
    const event = { sender: { id: 1 } }
    const note = join(root, 'note.md')
    await writeFile(note, 'note')
    await policy.authorize(event, IPC_CHANNELS.FS_STAT_BATCH, [[note]])
    await assert.rejects(
      policy.authorize(event, IPC_CHANNELS.FS_STAT_BATCH, [[join(outside, 'private.md')]])
    )
    await assert.rejects(
      policy.authorize(event, IPC_CHANNELS.FS_STAT_BATCH, [Array(257).fill(note)])
    )
  })
})

// Backlink index, link rewriting on move, delete grace window.
// Run with Electron's Node runtime so the installed SQLite ABI matches:
//   npm run test:backlinks
//
// A links to B in most cases below. "B moved" means the target moved (other
// notes' hrefs must change); "A moved" means the source moved (its own
// relative hrefs must change).
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm, rename } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { build } from 'esbuild'

const root = process.cwd()
const result = await build({
  stdin: {
    contents: [
      'src/main/backlinks/markdownLinks.ts',
      'src/main/backlinks/backlinkIndex.ts',
      'src/main/backlinks/backlinkService.ts',
      'src/main/backlinks/linkGraph.ts',
      'src/main/maek/databaseDb.ts',
      'src/main/maek/databaseHandlers.ts'
    ]
      .map((file) => `export * from ${JSON.stringify(resolve(root, file))}`)
      .join('\n'),
    resolveDir: root
  },
  bundle: true,
  format: 'cjs',
  platform: 'node',
  packages: 'external',
  write: false
})
const require = createRequire(import.meta.url)
const Module = require('node:module')
const bundle = new Module(resolve(root, '.backlinks-test.cjs'))
bundle.filename = resolve(root, '.backlinks-test.cjs')
bundle.paths = Module._nodeModulePaths(root)
bundle._compile(result.outputFiles[0].text, bundle.filename)
const api = bundle.exports

const handlers = new Map()
api.registerDatabaseHandlers({ handle: (channel, handler) => handlers.set(channel, handler) })
const call = (channel, request) => handlers.get(`database:${channel}`)(null, request)

const changed = []
api.setBacklinksChangedListener((workspacePath, targets) => changed.push(...targets))

async function write(folder, relativePath, content) {
  const target = join(folder, ...relativePath.split('/'))
  await mkdir(join(target, '..'), { recursive: true })
  await writeFile(target, content)
  return target
}
const read = (folder, relativePath) => readFile(join(folder, ...relativePath.split('/')), 'utf8')

async function workspace(files, fn) {
  const folder = await mkdtemp(join(tmpdir(), 'maek-backlinks-'))
  try {
    for (const [relativePath, content] of Object.entries(files))
      await write(folder, relativePath, content)
    const db = await api.getDatabaseDb(folder)
    await api.reconcileBacklinks(db, folder)
    await fn(folder, db)
  } finally {
    await api.flushBacklinkRemovals(folder)
    api.closeDatabaseDb(folder)
    await rm(folder, { recursive: true, force: true })
  }
}

const sourcesOf = (db, target) => api.getBacklinks(db, target).map((item) => item.sourcePath)

/** What the FILE_MOVE handler does: rename on disk, then fix links. */
async function move(folder, from, to) {
  const oldPath = join(folder, ...from.split('/'))
  const newPath = join(folder, ...to.split('/'))
  await mkdir(join(newPath, '..'), { recursive: true })
  await rename(oldPath, newPath)
  return api.updateWorkspaceLinksAfterMove(folder, oldPath, newPath)
}

// ---------------------------------------------------------------------------
// Extractor

test('extractor: links in the body only, resolved to workspace paths', () => {
  const raw = [
    '---',
    'related: "[B](./B.md)"',
    '---',
    '# Title',
    'See [B](./B.md#part) and [web](https://example.com) and [top](#top).',
    '`[code](./Code.md)` stays code.',
    '```',
    '[fenced](./Fenced.md)',
    '```',
    '    [indented](./Indented.md)',
    '![pic](../assets/pic.png)',
    '[한글](./%ED%95%9C%EA%B8%80%20%EB%85%B8%ED%8A%B8.md) and [up](../Up.md)',
    '[escape](../../../Outside.md) [mail](mailto:a@b.c) [scheme](obsidian://x)',
    '| a | [cell](./Cell.md) |',
    '|---|---|',
    '| [row](./Row.md) | x |',
    '[ref link][r]',
    '',
    '[r]: ./Ref.md'
  ].join('\n')
  const links = api.extractLinks(raw, 'notes/A.md')
  assert.deepEqual(
    links.map((link) => [link.target, link.line, link.embed]),
    [
      ['notes/B.md', 5, false],
      ['assets/pic.png', 11, true],
      ['notes/한글 노트.md', 12, false],
      ['Up.md', 12, false],
      ['notes/Cell.md', 14, false],
      ['notes/Row.md', 16, false],
      ['notes/Ref.md', 17, false]
    ]
  )
  assert.equal(links[0].text, 'See B and web and top.')
})

test('extractor: NFD file names and hrefs are stored as NFC', () => {
  const nfd = '한글'.normalize('NFD')
  const links = api.extractLinks(`[x](./${encodeURIComponent(nfd)}.md)`, `${nfd}/A.md`)
  assert.equal(links[0].target, `${'한글'.normalize('NFC')}/한글.md`)
})

// ---------------------------------------------------------------------------
// Index

test('index: backlinks follow edits, and a warm reconcile reads nothing', async () => {
  await workspace(
    { 'A.md': 'Link to [B](./B.md)\n', 'B.md': '# B\n', 'C.md': 'No links\n' },
    async (folder, db) => {
      assert.deepEqual(sourcesOf(db, 'B.md'), ['A.md'])
      assert.deepEqual(api.getBacklinks(db, 'B.md')[0].snippets, [{ line: 1, text: 'Link to B' }])

      await write(folder, 'C.md', 'Also [B](B.md) and [self](./C.md)\n')
      await api.reindexSource(db, folder, join(folder, 'C.md'))
      assert.deepEqual(sourcesOf(db, 'B.md'), ['A.md', 'C.md'])
      assert.deepEqual(sourcesOf(db, 'C.md'), [], 'self-links are not backlinks')

      await write(folder, 'A.md', 'Link removed\n')
      await api.reindexSource(db, folder, join(folder, 'A.md'))
      assert.deepEqual(sourcesOf(db, 'B.md'), ['C.md'])

      const again = await api.reconcileBacklinks(db, folder)
      assert.deepEqual(again.targets, [], 'nothing changed, nothing re-parsed')
      assert.equal(again.sources, 3)
    }
  )
})

test('index: reconcile picks up notes changed or removed while the app was closed', async () => {
  await workspace(
    { 'A.md': '[B](./B.md)\n', 'B.md': '', 'D.md': '[B](./B.md)\n' },
    async (folder, db) => {
      await rm(join(folder, 'D.md'))
      await write(folder, 'E.md', '[B](./B.md) longer text\n')
      await api.reconcileBacklinks(db, folder)
      assert.deepEqual(sourcesOf(db, 'B.md'), ['A.md', 'E.md'])
    }
  )
})

// ---------------------------------------------------------------------------
// B (the target) renamed, moved, deleted

const AB = {
  'notes/A.md': [
    '---',
    'status: draft',
    '---',
    'Intro [B](./B.md#heading) and again [b](B.md).',
    '`[B](./B.md)` in code stays.',
    '```',
    '[B](./B.md)',
    '```',
    '[other](./Other.md)',
    ''
  ].join('\n'),
  'notes/B.md': '# B\n',
  'notes/Other.md': ''
}

test('B renamed: links to B in A are rewritten, the rest of A is untouched', async () => {
  await workspace(AB, async (folder, db) => {
    const before = await read(folder, 'notes/A.md')
    const update = await move(folder, 'notes/B.md', 'notes/B renamed.md')
    assert.deepEqual(update.files, [join(folder, 'notes', 'A.md')])
    assert.equal(update.links, 2)
    const after = await read(folder, 'notes/A.md')
    assert.equal(
      after,
      before
        .replace('[B](./B.md#heading)', '[B](./B%20renamed.md#heading)')
        .replace('[b](B.md)', '[b](B%20renamed.md)')
    )
    assert.match(after, /`\[B\]\(\.\/B\.md\)` in code stays/)
    assert.match(after, /```\n\[B\]\(\.\/B\.md\)\n```/)
    assert.deepEqual(sourcesOf(db, 'notes/B renamed.md'), ['notes/A.md'])
    assert.deepEqual(sourcesOf(db, 'notes/B.md'), [])
  })
})

test('B moved to another folder: A points at the new place', async () => {
  await workspace(AB, async (folder, db) => {
    await move(folder, 'notes/B.md', 'archive/2026/B.md')
    const after = await read(folder, 'notes/A.md')
    assert.match(after, /\[B\]\(\.\.\/archive\/2026\/B\.md#heading\)/)
    assert.match(after, /\[b\]\(\.\.\/archive\/2026\/B\.md\)/)
    assert.match(after, /\[other\]\(\.\/Other\.md\)/, 'unrelated link unchanged')
    assert.deepEqual(sourcesOf(db, 'archive/2026/B.md'), ['notes/A.md'])
  })
})

test('B deleted: A keeps its link; restoring B brings the backlink back', async () => {
  await workspace(AB, async (folder, db) => {
    const bPath = join(folder, 'notes', 'B.md')
    await rm(bPath)
    await api.handleBacklinkFileEvent(folder, 'unlink', bPath, 10)
    await api.flushBacklinkRemovals(folder)
    assert.match(await read(folder, 'notes/A.md'), /\[B\]\(\.\/B\.md#heading\)/, 'A untouched')
    await write(folder, 'notes/B.md', '# B\n')
    await api.handleBacklinkFileEvent(folder, 'add', bPath, 10)
    assert.deepEqual(sourcesOf(db, 'notes/B.md'), ['notes/A.md'])
  })
})

// ---------------------------------------------------------------------------
// A (the source) renamed, moved, deleted

test('A renamed in place: its links still work and B lists the new name', async () => {
  await workspace(AB, async (folder, db) => {
    const before = await read(folder, 'notes/A.md')
    const update = await move(folder, 'notes/A.md', 'notes/A renamed.md')
    assert.deepEqual(update.files, [], 'same folder: nothing to rewrite')
    assert.equal(await read(folder, 'notes/A renamed.md'), before)
    assert.deepEqual(sourcesOf(db, 'notes/B.md'), ['notes/A renamed.md'])
  })
})

test('moving a note preserves its relative video embed', async () => {
  await workspace({ 'notes/A.md': '![Clip](./.maek-assets/c.mp4)\n' }, async (folder) => {
    await mkdir(join(folder, 'notes/.maek-assets'), { recursive: true })
    await writeFile(join(folder, 'notes/.maek-assets/c.mp4'), 'video')
    await move(folder, 'notes/A.md', 'projects/A.md')
    assert.equal(await read(folder, 'projects/A.md'), '![Clip](../notes/.maek-assets/c.mp4)\n')
  })
})

test('A moved to another folder: its own relative links are rewritten', async () => {
  await workspace(AB, async (folder, db) => {
    const update = await move(folder, 'notes/A.md', 'projects/deep/A.md')
    assert.deepEqual(update.files, [join(folder, 'projects', 'deep', 'A.md')])
    const after = await read(folder, 'projects/deep/A.md')
    assert.match(after, /\[B\]\(\.\.\/\.\.\/notes\/B\.md#heading\)/)
    assert.match(after, /\[other\]\(\.\.\/\.\.\/notes\/Other\.md\)/)
    assert.match(after, /`\[B\]\(\.\/B\.md\)` in code stays/)
    assert.deepEqual(sourcesOf(db, 'notes/B.md'), ['projects/deep/A.md'])
  })
})

test('A deleted: B loses the backlink after the grace window; undo inside it keeps it', async () => {
  await workspace(AB, async (folder, db) => {
    const aPath = join(folder, 'notes', 'A.md')
    const content = await read(folder, 'notes/A.md')

    // Undo inside the window: nothing flickers.
    await rm(aPath)
    await api.handleBacklinkFileEvent(folder, 'unlink', aPath, 5_000)
    assert.deepEqual(sourcesOf(db, 'notes/B.md'), ['notes/A.md'], 'kept during the window')
    await write(folder, 'notes/A.md', content)
    await api.handleBacklinkFileEvent(folder, 'add', aPath, 5_000)
    await api.flushBacklinkRemovals(folder)
    assert.deepEqual(sourcesOf(db, 'notes/B.md'), ['notes/A.md'])

    // A real delete.
    await rm(aPath)
    await api.handleBacklinkFileEvent(folder, 'unlink', aPath, 20)
    await new Promise((done) => setTimeout(done, 60))
    assert.deepEqual(sourcesOf(db, 'notes/B.md'), [])

    // Restore later (undo of the delete): back again.
    await write(folder, 'notes/A.md', content)
    await api.handleBacklinkFileEvent(folder, 'add', aPath, 20)
    assert.deepEqual(sourcesOf(db, 'notes/B.md'), ['notes/A.md'])
  })
})

test('A moved outside the app: detected as a move from the matching bytes', async () => {
  await workspace(AB, async (folder, db) => {
    const oldPath = join(folder, 'notes', 'A.md')
    const newPath = join(folder, 'notes', 'A2.md')
    await rename(oldPath, newPath)
    await api.handleBacklinkFileEvent(folder, 'unlink', oldPath, 60_000)
    await api.handleBacklinkFileEvent(folder, 'add', newPath, 60_000)
    assert.deepEqual(sourcesOf(db, 'notes/B.md'), ['notes/A2.md'], 'old path dropped at once')
  })
})

// ---------------------------------------------------------------------------
// Folders, both ends, undo

test('folder holding A and B moved: inner links stay, links from outside follow', async () => {
  await workspace(
    {
      'notes/A.md': '[B](./B.md) [out](../Index.md)\n',
      'notes/B.md': '',
      'Index.md': '[A](./notes/A.md) [folder](./notes)\n'
    },
    async (folder, db) => {
      await move(folder, 'notes', 'archive/notes')
      assert.equal(await read(folder, 'archive/notes/A.md'), '[B](./B.md) [out](../../Index.md)\n')
      assert.equal(
        await read(folder, 'Index.md'),
        '[A](./archive/notes/A.md) [folder](./archive/notes)\n'
      )
      assert.deepEqual(sourcesOf(db, 'archive/notes/B.md'), ['archive/notes/A.md'])
      assert.deepEqual(sourcesOf(db, 'archive/notes/A.md'), ['Index.md'])
    }
  )
})

test('undo of a move (moving back) restores the links', async () => {
  // Links as the app writes them (`./` and `../`).
  const appLinks = {
    'notes/A.md': '[B](./B.md#heading) [up](../Home.md) ![img](./img/p.png)\n',
    'notes/B.md': '[A](./A.md)\n',
    'Home.md': '[A](./notes/A.md) [B](./notes/B.md)\n',
    'notes/img/p.png': ''
  }
  await workspace(appLinks, async (folder) => {
    const home = await read(folder, 'Home.md')
    const before = await read(folder, 'notes/A.md')
    await move(folder, 'notes/B.md', 'elsewhere/B.md')
    await move(folder, 'notes/A.md', 'x/y/A.md')
    assert.match(await read(folder, 'x/y/A.md'), /\[B\]\(\.\.\/\.\.\/elsewhere\/B\.md#heading\)/)
    assert.match(await read(folder, 'x/y/A.md'), /!\[img\]\(\.\.\/\.\.\/notes\/img\/p\.png\)/)
    await move(folder, 'x/y/A.md', 'notes/A.md')
    await move(folder, 'elsewhere/B.md', 'notes/B.md')
    assert.equal(await read(folder, 'notes/A.md'), before)
    assert.equal(await read(folder, 'Home.md'), home)
    // B's own link was rewritten while B sat elsewhere; back home, `../notes/A.md`
    // still reaches A, so it is left as is.
    assert.deepEqual(
      api.extractLinks(await read(folder, 'notes/B.md'), 'notes/B.md').map((link) => link.target),
      ['notes/A.md']
    )
  })
})

test('a note in a folder that is removed as a whole loses its rows', async () => {
  await workspace({ 'sub/A.md': '[B](../B.md)\n', 'B.md': '' }, async (folder, db) => {
    await rm(join(folder, 'sub'), { recursive: true })
    await api.handleBacklinkFolderEvent(folder, 'unlink', join(folder, 'sub'), 10)
    await api.flushBacklinkRemovals(folder)
    assert.deepEqual(sourcesOf(db, 'B.md'), [])
  })
})

// ---------------------------------------------------------------------------
// Database renames

test('database row renamed: links to the row note are rewritten', async () => {
  await workspace(
    { 'Daily.md': 'Today: [Write plan](./Tasks/Write%20plan.md)\n' },
    async (folder, db) => {
      const created = await call('create', {
        workspacePath: folder,
        folderPath: 'Tasks',
        name: 'Tasks'
      })
      assert.equal(created.success, true, created.error)
      await write(folder, 'Tasks/Write plan.md', '---\nstatus: todo\n---\n')
      await api.reconcileBacklinks(db, folder)
      assert.deepEqual(sourcesOf(db, 'Tasks/Write plan.md'), ['Daily.md'])
      const { rows } = await call('sync', {
        workspacePath: folder,
        databaseId: created.database.id
      })
      const row = rows.find((candidate) => candidate.fileName === 'Write plan.md')
      const renamed = await call('renameRow', {
        workspacePath: folder,
        databaseId: created.database.id,
        rowId: row.id,
        newTitle: 'Ship plan',
        expectedRowHash: row.fileHash
      })
      assert.equal(renamed.success, true, renamed.error)
      assert.deepEqual(renamed.linksUpdated?.files, [join(folder, 'Daily.md')])
      assert.equal(await read(folder, 'Daily.md'), 'Today: [Write plan](./Tasks/Ship%20plan.md)\n')
      assert.deepEqual(sourcesOf(db, 'Tasks/Ship plan.md'), ['Daily.md'])
    }
  )
})

test('database folder renamed: links to the database and its rows follow', async () => {
  await workspace({ 'Home.md': '[db](./Tasks) [one](./Tasks/One.md)\n' }, async (folder, db) => {
    const created = await call('create', {
      workspacePath: folder,
      folderPath: 'Tasks',
      name: 'Tasks'
    })
    assert.equal(created.success, true, created.error)
    await write(folder, 'Tasks/One.md', '---\nstatus: todo\n---\n[home](../Home.md)\n')
    await api.reconcileBacklinks(db, folder)
    const renamed = await call('rename', {
      workspacePath: folder,
      databaseId: created.database.id,
      newName: 'Projects'
    })
    assert.equal(renamed.success, true, renamed.error)
    assert.equal(await read(folder, 'Home.md'), '[db](./Projects) [one](./Projects/One.md)\n')
    assert.equal(
      await read(folder, 'Projects/One.md'),
      '---\nstatus: todo\n---\n[home](../Home.md)\n',
      'same depth: the row note needs no change'
    )
  })
})

test('change events are reported to the listener', async () => {
  changed.length = 0
  await workspace({ 'A.md': '', 'B.md': '' }, async (folder) => {
    const aPath = await write(folder, 'A.md', '[B](./B.md)\n')
    await api.handleBacklinkFileEvent(folder, 'change', aPath)
    assert.ok(changed.includes('B.md'))
  })
})

// ---------------------------------------------------------------------------
// Page API reads: page.links, page.linkGraph

const GRAPH = {
  'Home.md':
    '[A](./notes/A.md) [A again](./notes/A.md) [gone](./Gone.md) [db](./Tasks) [pdf](./doc.pdf) [self](./Home.md)\n',
  'notes/A.md': '[B](./B.md)\n',
  'notes/B.md': '![img](./p.png)\n',
  'notes/Orphan.md': '# alone\n',
  'Tasks/Row.md': '[home](../Home.md)\n',
  'doc.pdf': '',
  'notes/p.png': '',
  'node_modules/x/Hidden.md': '[A](../../notes/A.md)\n'
}

test('link graph: notes, merged edges, kinds, no self-links or embeds', async () => {
  await workspace(GRAPH, async (folder, db) => {
    const graph = await api.readLinkGraph(db, folder, {})
    const nodes = Object.fromEntries(graph.nodes.map((node) => [node.path, node]))
    assert.deepEqual(Object.keys(nodes).sort(), [
      'Gone.md',
      'Home.md',
      'Tasks/Row.md',
      'notes/A.md',
      'notes/B.md',
      'notes/Orphan.md'
    ])
    assert.equal(nodes['Gone.md'].kind, 'missing')
    assert.equal(nodes['notes/Orphan.md'].backlinks, 0)
    assert.equal(nodes['notes/A.md'].title, 'A')
    assert.equal(nodes['notes/A.md'].folder, 'notes')
    assert.deepEqual(
      graph.edges.find((edge) => edge.source === 'Home.md' && edge.target === 'notes/A.md'),
      { source: 'Home.md', target: 'notes/A.md', count: 2 }
    )
    assert.ok(!graph.edges.some((edge) => edge.source === edge.target))
    assert.ok(!graph.edges.some((edge) => edge.target === 'notes/p.png'), 'embeds are not edges')
    assert.ok(!graph.nodes.some((node) => node.path.startsWith('node_modules')))
    assert.equal(graph.truncated, false)

    const withFiles = await api.readLinkGraph(db, folder, {
      include: { files: true, missing: false }
    })
    const kinds = Object.fromEntries(withFiles.nodes.map((node) => [node.path, node.kind]))
    assert.equal(kinds['Tasks'], 'folder')
    assert.equal(kinds['doc.pdf'], 'file')
    assert.equal(kinds['Gone.md'], undefined)
  })
})

test('link graph: from limits the sources; limit keeps the most connected nodes', async () => {
  await workspace(GRAPH, async (folder, db) => {
    const scoped = await api.readLinkGraph(db, folder, { from: 'notes' })
    assert.deepEqual(
      scoped.edges.map((edge) => `${edge.source}>${edge.target}`),
      ['notes/A.md>notes/B.md']
    )
    assert.ok(scoped.nodes.some((node) => node.path === 'notes/Orphan.md'))
    assert.ok(!scoped.nodes.some((node) => node.path === 'Home.md'))

    const top = await api.readLinkGraph(db, folder, { limit: 2 })
    assert.equal(top.truncated, true)
    assert.equal(top.nodes.length, 2)
    assert.equal(top.total, 6)
    const kept = new Set(top.nodes.map((node) => node.path))
    assert.ok(top.edges.every((edge) => kept.has(edge.source) && kept.has(edge.target)))
  })
})

test('note links: outgoing with lines and kinds, backlinks with snippets', async () => {
  await workspace(GRAPH, async (folder, db) => {
    const home = await api.readNoteLinks(db, folder, 'Home.md')
    assert.deepEqual(
      home.outgoing.map((link) => [link.path, link.kind, link.lines]),
      [
        ['notes/A.md', 'note', [1, 1]],
        ['Gone.md', 'missing', [1]],
        ['Tasks', 'folder', [1]],
        ['doc.pdf', 'file', [1]]
      ]
    )
    assert.deepEqual(
      home.backlinks.map((link) => link.path),
      ['Tasks/Row.md']
    )
    const a = await api.readNoteLinks(db, folder, 'notes/A.md')
    assert.deepEqual(a.backlinks[0].snippets, [{ line: 1, text: 'A A again gone db pdf self' }])
  })
})

test('reconcile indexes more than 20000 notes and failed rebuild keeps the index', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'maek-backlinks-large-'))
  try {
    for (let start = 0; start < 20001; start += 200)
      await Promise.all(
        Array.from({ length: Math.min(200, 20001 - start) }, (_, i) =>
          writeFile(join(folder, start + i + '.md'), '[Target](Target.md)')
        )
      )
    const db = await api.getDatabaseDb(folder)
    const result = await api.reconcileBacklinks(db, folder)
    assert.equal(result.sources, 20001)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM link_sources').get().n, 20001)
    const moved = folder + '-moved'
    await rename(folder, moved)
    try {
      await assert.rejects(api.rebuildBacklinks(db, folder))
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM link_sources').get().n, 20001)
    } finally {
      await rename(moved, folder)
    }
  } finally {
    api.closeDatabaseDb(folder)
    await rm(folder, { recursive: true, force: true })
  }
})

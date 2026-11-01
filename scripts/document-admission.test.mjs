import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { loadTs } from './lib/loadTs.mjs'
import { Schema } from '@tiptap/pm/model'
import MarkdownIt from 'markdown-it'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { EditorState } from '@tiptap/pm/state'

const { assessMarkdownContent, MARKDOWN_LIMITS } = await loadTs('src/shared/documentAdmission.ts')
const { readDocumentFile } = await loadTs('src/main/fs/readDocumentFile.ts')
const { createLastDocumentSerializer, serializeMarkdownDocument } = await loadTs(
  'src/renderer/features/editor/utils/lastDocumentSerializer.ts'
)
const { assessEditorDocument, DocumentAdmission } = await loadTs(
  'src/renderer/features/editor/extensions/documentAdmission.ts'
)
const { MaekMarkdown } = await loadTs('src/renderer/features/editor/extensions/markdown.ts', {
  alias: { 'punycode.js': resolve('node_modules/punycode.js/punycode.js') }
})

test('admission distinguishes text length from block, code, table and markup expansion', () => {
  assert.equal(assessMarkdownContent('a'.repeat(256 * 1024)), null)
  assert.equal(
    assessMarkdownContent('paragraph\n\n'.repeat(MARKDOWN_LIMITS.blocks + 1)).code,
    'blocks'
  )
  assert.equal(
    assessMarkdownContent('```js\n' + 'x'.repeat(MARKDOWN_LIMITS.codeCharacters + 1) + '\n```')
      .code,
    'code'
  )
  assert.equal(
    assessMarkdownContent('````js\n```\n' + 'x'.repeat(MARKDOWN_LIMITS.codeCharacters + 1)).code,
    'code'
  )
  assert.equal(
    assessMarkdownContent('|x'.repeat(MARKDOWN_LIMITS.tableCells + 1)).code,
    'table-cells'
  )
  assert.equal(assessMarkdownContent('<b>x</b>'.repeat(MARKDOWN_LIMITS.markup)).code, 'markup')
  assert.equal(assessMarkdownContent('한'.repeat(MARKDOWN_LIMITS.bytes / 3 + 1)).code, 'bytes')
})

test('bounded reads return either full content with its baseline or a blocked result without content', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maek-admission-'))
  try {
    const raw = '\uFEFF---\r\ntitle: note\r\n---\r\n\r\nBody\r\n'
    const path = join(dir, 'note.md')
    await writeFile(path, raw)
    const allowed = await readDocumentFile(path, 'text/markdown')
    assert.equal(allowed.kind, 'markdown')
    assert.equal(allowed.content, raw)
    assert.equal(allowed.baseline.size, Buffer.byteLength(raw))
    const large = 'x'.repeat(MARKDOWN_LIMITS.bytes + 1)
    await writeFile(path, large)
    const blocked = await readDocumentFile(path, 'text/markdown')
    assert.equal(blocked.kind, 'blocked')
    assert.equal('content' in blocked, false)
    assert.equal('baseline' in blocked, false)
    assert.equal(await readFile(path, 'utf8'), large)
    await writeFile(path, 'paragraph\n\n'.repeat(MARKDOWN_LIMITS.blocks + 1))
    assert.equal((await readDocumentFile(path, 'text/markdown')).kind, 'blocked')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('document reads have a finite shared queue and overflow remains an identifiable blocked result', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'maek-admission-queue-'))
  try {
    const path = join(dir, 'note.md')
    await writeFile(path, 'Body\n')
    const count = MARKDOWN_LIMITS.concurrentReads + MARKDOWN_LIMITS.queuedReads + 3
    const results = await Promise.all(
      Array.from({ length: count }, () => readDocumentFile(path, 'text/markdown'))
    )
    const overflow = results.filter(
      (result) => result.kind === 'blocked' && result.reason.code === 'read-capacity'
    )
    assert.equal(overflow.length, 3)
    assert(overflow.every((result) => result.filePath === path && !('content' in result)))
    assert.equal((await readDocumentFile(path, 'text/markdown')).kind, 'markdown')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('serialization reuses only the latest immutable document and does not cache a failure', () => {
  const read = createLastDocumentSerializer()
  const first = {},
    second = {}
  let calls = 0
  const serialize = () => String(++calls)
  assert.equal(read(first, serialize), '1')
  assert.equal(read(first, serialize), '1')
  assert.equal(read(second, serialize), '2')
  assert.equal(read(first, serialize), '3')
  assert.throws(() =>
    read(second, () => {
      throw new Error('failure')
    })
  )
  assert.equal(read(second, serialize), '4')
})

const schema = new Schema({
  nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*' }, text: {} }
})
test('programmatic growth rejects before commit and keeps the original document intact', () => {
  const before = schema.node('doc', null, [
    schema.node('paragraph', null, [schema.text('Existing draft')])
  ])
  const tooLarge = schema.node(
    'doc',
    null,
    Array.from({ length: MARKDOWN_LIMITS.documentNodes + 1 }, () => schema.node('paragraph'))
  )
  assert.equal(assessEditorDocument(before), null)
  assert.equal(assessEditorDocument(tooLarge).code, 'document-nodes')
  let rejects = 0
  const extension = DocumentAdmission.configure({ onRejected: () => rejects++ })
  const [plugin] = extension.config.addProseMirrorPlugins.call({ options: extension.options })
  assert.equal(plugin.spec.filterTransaction({ docChanged: true, doc: tooLarge }), false)
  assert.equal(before.textContent, 'Existing draft')
  assert.equal(rejects, 1)
  assert.equal(plugin.spec.filterTransaction({ docChanged: false, doc: tooLarge }), true)
})

test('incoming transactions enforce the same 4000-block lexical policy before commit and reuse accepted serialization', () => {
  const editor = new Editor({
    element: null,
    extensions: [StarterKit, MaekMarkdown],
    content: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Original draft' }] }]
    }
  })
  const snapshot = createLastDocumentSerializer()
  const serializer = editor.storage.markdown.serializer
  const originalSerialize = serializer.serialize.bind(serializer)
  let calls = 0
  serializer.serialize = (document) => {
    calls++
    return originalSerialize(document)
  }
  let rejected = 0
  const extension = DocumentAdmission.configure({
    readSnapshot: snapshot,
    onRejected: () => rejected++
  })
  const [plugin] = extension.config.addProseMirrorPlugins.call({
    options: extension.options,
    editor
  })
  let state = EditorState.create({
    schema: editor.schema,
    doc: editor.state.doc,
    plugins: [plugin]
  })
  const paragraphs = (length) =>
    Array.from({ length }, () =>
      editor.schema.nodes.paragraph.create(null, editor.schema.text('paragraph'))
    )
  const admitted = state.applyTransaction(
    state.tr.replaceWith(0, state.doc.content.size, paragraphs(MARKDOWN_LIMITS.blocks))
  )
  assert.equal(admitted.transactions.length, 1)
  state = admitted.state
  assert.equal(state.doc.childCount, MARKDOWN_LIMITS.blocks)
  const admittedMarkdown = snapshot(state.doc, () => serializeMarkdownDocument(editor, state.doc))
  assert.equal(assessMarkdownContent(admittedMarkdown), null)
  assert.equal(calls, 1)
  state = state.applyTransaction(state.tr.setMeta('selection-only-test', true)).state
  assert.equal(calls, 1)
  const refused = state.applyTransaction(
    state.tr.replaceWith(0, state.doc.content.size, paragraphs(MARKDOWN_LIMITS.blocks + 1))
  )
  assert.equal(refused.transactions.length, 0)
  assert.equal(refused.state.doc, state.doc)
  assert.equal(rejected, 1)
  assert.equal(calls, 2)
  const literalMarkup = state.applyTransaction(
    state.tr.replaceWith(
      0,
      state.doc.content.size,
      editor.schema.nodes.paragraph.create(
        null,
        editor.schema.text('*'.repeat(MARKDOWN_LIMITS.markup + 1))
      )
    )
  )
  assert.equal(literalMarkup.transactions.length, 0)
  assert.equal(literalMarkup.state.doc, state.doc)
  assert.equal(rejected, 2)
  assert.equal(
    snapshot(state.doc, () => serializeMarkdownDocument(editor, state.doc)),
    admittedMarkdown
  )
})

test('Markdown parser setup disables setext before the first parse and remains idempotent', () => {
  const [rules] = MaekMarkdown.config.addExtensions.call({ parent: () => [] })
  const setup = rules.config.addStorage().markdown.parse.setup
  const parser = new MarkdownIt()
  assert.match(parser.render('Paragraph\n- '), /<h2>/)
  setup(parser)
  assert.doesNotMatch(parser.render('Paragraph\n- '), /<h2>/)
  assert.match(parser.render('# Heading'), /<h1>/)
  setup(parser)
  assert.doesNotMatch(parser.render('Paragraph\n- '), /<h2>/)
})

const alias = {
  '@renderer/features/spreadsheet': resolve('scripts/fixtures/save-pipeline/spreadsheetStub.ts'),
  '@renderer': resolve('src/renderer')
}
const api = await loadTs('scripts/fixtures/save-pipeline/entry.ts', { alias })
const { createBlockedTabOpenPayload, createPreviewTabOpenPayload } = await loadTs(
  'src/renderer/features/editor/utils/readFileView.ts',
  { alias }
)
const writes = []
globalThis.window = {
  api: {
    writeFile: async (...args) => {
      writes.push(args)
      return { success: true, baseline: { hash: 'new', size: 0, mtimeMs: 0 } }
    }
  }
}
test('blocked reloads cannot save partial content and dirty or pending drafts stay editable with their baseline', async () => {
  api.useTabStore.getState().closeAllTabs({ preserveInHistory: false })
  const base = { hash: 'original', size: 4, mtimeMs: 0 }
  const payload = api.splitFrontmatter('Body', base)
  api.useTabStore.getState().openTab('/fixture/note.md', 'note.md', 'fixture', payload, false)
  const sessionId = api.useTabStore.getState().tabs[0].sessionId
  const blocked = createBlockedTabOpenPayload({ code: 'blocks', limit: MARKDOWN_LIMITS.blocks })
  api.useTabStore.getState().reloadContent('/fixture/note.md', blocked)
  let current = api.useTabStore.getState().tabs[0]
  assert.equal(current.viewKind, 'blocked')
  assert.equal(current.bodyContent, '')
  assert.equal(await api.saveTabSession(sessionId), 'missing')
  assert.equal(writes.length, 0)
  api.useTabStore.getState().reloadContent(current.id, payload)
  api.useTabStore.getState().updateBodyContent(current.id, 'Draft')
  api.useTabStore.getState().reloadContent(current.id, blocked)
  current = api.useTabStore.getState().tabs[0]
  assert.equal(current.bodyContent, 'Draft')
  assert.equal(current.diskBaseline.hash, base.hash)
  assert.equal(current.saveState.status, 'conflict')
  assert.equal(await api.saveTabSession(sessionId), 'conflict')
  assert.equal(writes.length, 0)
  api.useTabStore.getState().reloadContent(current.id, payload)
  const unregister = api.registerEditBuffer(sessionId, {
    hasPending: () => true,
    flush: () => {},
    discard: () => {}
  })
  api.useTabStore.getState().reloadContent(current.id, blocked)
  assert.equal(api.useTabStore.getState().tabs[0].viewKind, 'editor')
  assert.equal(api.useTabStore.getState().tabs[0].saveState.status, 'conflict')
  unregister()
  api.useTabStore
    .getState()
    .reloadContent(current.id, { ...createPreviewTabOpenPayload('text'), bodyContent: 'PREFIX' })
  assert.equal(api.useTabStore.getState().tabs[0].viewKind, 'preview')
  assert.equal(await api.saveTabSession(sessionId), 'missing')
  assert.equal(writes.length, 0)
})

test('an explicit reload of a blocked disk note keeps draft, baseline and pending fields', async () => {
  api.useTabStore.getState().closeAllTabs({ preserveInHistory: false })
  const base = { hash: 'original', size: 4, mtimeMs: 0 }
  api.useTabStore
    .getState()
    .openTab(
      '/fixture/reload.md',
      'reload.md',
      'fixture',
      api.splitFrontmatter('Body', base),
      false
    )
  const sessionId = api.useTabStore.getState().tabs[0].sessionId
  api.useTabStore.getState().updateBodyContent('/fixture/reload.md', 'My draft')
  let discarded = false
  const unregister = api.registerEditBuffer(sessionId, {
    hasPending: () => true,
    flush: () => {},
    discard: () => {
      discarded = true
    }
  })
  window.api.readFile = async (filePath) => ({
    success: true,
    kind: 'blocked',
    filePath,
    size: 4_000_000,
    mime: 'text/markdown',
    isBinary: false,
    reason: { code: 'bytes', limit: MARKDOWN_LIMITS.bytes }
  })
  await assert.rejects(api.reloadTabFromDisk(sessionId), /Your draft has been kept/)
  const current = api.useTabStore.getState().tabs[0]
  assert.equal(current.bodyContent, 'My draft')
  assert.equal(current.diskBaseline.hash, base.hash)
  assert.equal(discarded, false)
  unregister()
})

test('store updates reject oversized body and properties without replacing the existing note', () => {
  api.useTabStore.getState().closeAllTabs({ preserveInHistory: false })
  api.useTabStore
    .getState()
    .openTab('/fixture/edit.md', 'edit.md', 'fixture', api.splitFrontmatter('Body'), false)
  api.useTabStore
    .getState()
    .updateBodyContent('/fixture/edit.md', 'a'.repeat(MARKDOWN_LIMITS.bytes + 1))
  assert.equal(api.useTabStore.getState().tabs[0].bodyContent, 'Body')
  api.useTabStore
    .getState()
    .updateFrontmatterRaw('/fixture/edit.md', 'a'.repeat(MARKDOWN_LIMITS.bytes + 1))
  assert.equal(api.useTabStore.getState().tabs[0].frontmatter.raw, null)
  assert.equal(api.useTabStore.getState().tabs[0].saveState.status, 'error')
})

test('a read-only preview payload cannot replace a dirty editor draft', async () => {
  api.useTabStore.getState().closeAllTabs({ preserveInHistory: false })
  const base = { hash: 'original', size: 4, mtimeMs: 0 }
  api.useTabStore
    .getState()
    .openTab(
      '/fixture/partial.md',
      'partial.md',
      'fixture',
      api.splitFrontmatter('Body', base),
      false
    )
  api.useTabStore.getState().updateBodyContent('/fixture/partial.md', 'My original draft')
  api.useTabStore.getState().reloadContent('/fixture/partial.md', {
    ...createPreviewTabOpenPayload('text'),
    bodyContent: 'PREFIX ONLY'
  })
  const current = api.useTabStore.getState().tabs[0]
  assert.equal(current.viewKind, 'editor')
  assert.equal(current.bodyContent, 'My original draft')
  assert.equal(current.diskBaseline.hash, base.hash)
  assert.equal(current.saveState.status, 'conflict')
  assert.equal(await api.saveTabSession(current.sessionId), 'conflict')
  assert.equal(writes.length, 0)
})

test('a rejected pending property prevents save success until the field is resolved', async () => {
  api.useTabStore.getState().closeAllTabs({ preserveInHistory: false })
  writes.length = 0
  api.useTabStore
    .getState()
    .openTab('/fixture/field.md', 'field.md', 'fixture', api.splitFrontmatter('Body'), false)
  const sessionId = api.useTabStore.getState().tabs[0].sessionId
  api.useTabStore.getState().updateBodyContent('/fixture/field.md', 'Draft')
  let pending = true
  const unregister = api.registerEditBuffer(sessionId, {
    hasPending: () => pending,
    flush: () => {
      api.useTabStore
        .getState()
        .updateFrontmatterRaw('/fixture/field.md', 'x'.repeat(MARKDOWN_LIMITS.bytes + 1))
    },
    discard: () => {
      pending = false
    }
  })
  assert.equal(await api.saveTabSession(sessionId), 'error')
  assert.equal(await api.saveTabSession(sessionId, { force: true }), 'error')
  assert.equal(writes.length, 0)
  assert.equal(api.useTabStore.getState().tabs[0].bodyContent, 'Draft')
  pending = false
  assert.equal(await api.saveTabSession(sessionId), 'saved')
  assert.equal(writes.length, 1)
  assert.equal(writes[0][1], 'Draft')
  unregister()
})

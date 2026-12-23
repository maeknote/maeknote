// Clipboard parsing against the shape of Electron's ClipboardItem. No system clipboard access.
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test, { after } from 'node:test'
import { build } from 'esbuild'

const folder = await mkdtemp(join(tmpdir(), 'maek-clipboard-'))
after(() => rm(folder, { recursive: true, force: true }))
await mkdir(join(folder, 'node_modules/electron'), { recursive: true })
await writeFile(
  join(folder, 'node_modules/electron/index.cjs'),
  `exports.nativeImage={createFromBuffer:(buffer)=>({isEmpty:()=>buffer.length===0,toPNG:()=>Buffer.concat([Buffer.from('png:'),buffer])})}`
)
await writeFile(
  join(folder, 'node_modules/electron/package.json'),
  JSON.stringify({ name: 'electron', main: 'index.cjs' })
)
await build({
  entryPoints: ['src/main/clipboard/clipboardContents.ts'],
  outfile: join(folder, 'clipboardContents.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  external: ['electron']
})
const { clipboardFilePaths, clipboardPng, parseFilePathCandidates } = await import(
  pathToFileURL(join(folder, 'clipboardContents.mjs')).href
)

const item = (payloads) => ({
  types: Object.keys(payloads),
  getType: async (type) => {
    const payload = payloads[type]
    if (payload instanceof Error) throw payload
    return typeof payload === 'string' ? new Blob([payload]) : payload
  }
})

const note = join(folder, 'Meeting notes.md')
const image = join(folder, '사진.png')
await writeFile(note, '')
await writeFile(image, '')

test('files copied in the OS file manager arrive as a URI list', async () => {
  const list = [note, image].map((path) => pathToFileURL(path).href).join('\r\n')
  assert.deepEqual(await clipboardFilePaths([item({ 'text/uri-list': list })]), [note, image])
})

test('a path is listed once even when several formats name it', async () => {
  const paths = await clipboardFilePaths([
    item({
      'text/plain': note,
      'electron application/bookmark': { title: '', url: pathToFileURL(note).href },
      'electron application/osclipboard;format="NSFilenamesPboardType"': `<?xml version="1.0"?><plist><array><string>${note}</string></array></plist>`
    })
  ])
  assert.deepEqual(paths, [note])
})

test('missing files, web links and unrelated formats name nothing', async () => {
  const paths = await clipboardFilePaths([
    item({
      'text/plain': `${join(folder, 'missing.md')}\nhttps://example.com/a.png`,
      'text/html': `<a href="${pathToFileURL(note).href}">note</a>`
    })
  ])
  assert.deepEqual(paths, [])
})

test('an unreadable format does not hide the readable ones', async () => {
  const paths = await clipboardFilePaths([
    item({
      'electron application/osclipboard;format="public.file-url"': new Error('unreadable'),
      'text/plain': note
    })
  ])
  assert.deepEqual(paths, [note])
})

test('malformed file URLs are skipped', () => {
  assert.deepEqual(parseFilePathCandidates('file://%zz\n/tmp/a.md'), ['/tmp/a.md'])
})

test('an image is returned as PNG and prefers the PNG representation', async () => {
  const both = item({ 'image/jpeg': new Blob(['jpeg']), 'image/png': new Blob(['png']) })
  assert.equal((await clipboardPng([both])).toString(), 'png:png')
  assert.equal(
    (await clipboardPng([item({ 'image/jpeg': new Blob(['jpeg']) })])).toString(),
    'png:jpeg'
  )
  assert.equal(await clipboardPng([item({ 'text/plain': 'text' })]), null)
  assert.equal(await clipboardPng([item({ 'image/png': new Blob([]) })]), null)
})

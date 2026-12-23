import assert from 'node:assert/strict'
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'

const { MediaStreams, authorizeMediaPath, describeMediaOpenError } = await loadTs(
  'src/main/preview/mediaStreams.ts'
)
const { FileAuthority } = await loadTs('src/main/security/fileAuthority.ts')
const { parseSingleByteRange, resolveByteRange } = await loadTs(
  'src/main/preview/fileRangeResponse.ts'
)
const { importNoteImages } = await loadTs('src/main/fs/noteImageImport.ts')
const { getPreviewFormatFromPath, resolvePreviewSource } = await loadTs(
  'src/main/preview/previewResolver.ts'
)

const bytes = Buffer.from(Array.from({ length: 1_024 }, (_, index) => index % 256))

async function fixture(t, name = 'A #1.MOV') {
  const root = await mkdtemp(join(tmpdir(), 'maek-stream-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = join(root, name)
  await writeFile(file, bytes)
  return { root, file, streams: new MediaStreams() }
}

test('byte ranges support open ends, suffixes and inclusive bounds', () => {
  assert.deepEqual(parseSingleByteRange('bytes=0-', 1_024), { start: 0, end: 1023 })
  assert.deepEqual(parseSingleByteRange('bytes=-500', 1_024), { start: 524, end: 1023 })
  assert.deepEqual(parseSingleByteRange('bytes=10-20', 1_024), { start: 10, end: 20 })
  assert.deepEqual(parseSingleByteRange('bytes=1000-2000', 1_024), { start: 1000, end: 1023 })
  for (const range of ['bytes=1024-', 'bytes=-0', 'bytes=16-15', 'bytes=1-2,3-4']) {
    assert.equal(parseSingleByteRange(range, 1_024), null)
  }
  assert.equal(parseSingleByteRange('bytes=-5', 0), null)
  for (const range of [null, 'bytes=1-2,3-4', 'bytes=16-15', 'items=0-1', 'bytes=-', 'nonsense']) {
    assert.equal(resolveByteRange(range, 1_024), 'whole', String(range))
  }
  for (const range of ['bytes=1024-', 'bytes=5000-6000', 'bytes=-0']) {
    assert.equal(resolveByteRange(range, 1_024), 'unsatisfiable', range)
  }
  assert.equal(resolveByteRange('bytes=0-', 0), 'unsatisfiable')
})

test('video streams expose exact bytes, metadata and range errors', async (t) => {
  const { file, streams } = await fixture(t)
  const { url, size, mime } = await streams.open(1, file)
  assert.ok(url.endsWith('/A%20%231.MOV'))
  assert.equal(size, bytes.length)
  assert.equal(mime, 'video/quicktime')
  const request = (range, method = 'GET') =>
    streams.handle(new Request(url, { method, headers: range ? { range } : {} }))

  for (const range of [
    [undefined, 200, null, bytes],
    ['bytes=0-', 206, 'bytes 0-1023/1024', bytes],
    ['bytes=10-20', 206, 'bytes 10-20/1024', bytes.subarray(10, 21)],
    ['bytes=-500', 206, 'bytes 524-1023/1024', bytes.subarray(524)]
  ]) {
    const [header, status, contentRange, expected] = range
    const response = await request(header)
    assert.equal(response.status, status)
    assert.equal(response.headers.get('content-range'), contentRange)
    assert.equal(response.headers.get('content-type'), 'video/quicktime')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal(response.headers.get('content-length'), String(expected.length))
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected)
  }

  const head = await request(undefined, 'HEAD')
  assert.equal(head.body, null)
  assert.equal(head.status, 200)
  assert.equal(head.headers.get('content-length'), String(size))
  const headRange = await request('bytes=10-20', 'HEAD')
  assert.equal(headRange.status, 206)
  assert.equal(headRange.body, null)
  assert.equal(headRange.headers.get('content-length'), '11')
  const invalid = await request('bytes=1024-')
  assert.equal(invalid.status, 416)
  assert.equal(invalid.headers.get('content-range'), 'bytes */1024')
  for (const ignored of ['bytes=1-2,3-4', 'bytes=16-15', 'items=0-1']) {
    const whole = await request(ignored)
    assert.equal(whole.status, 200, ignored)
    assert.equal(whole.headers.get('content-range'), null, ignored)
    assert.deepEqual(Buffer.from(await whole.arrayBuffer()), bytes, ignored)
  }
  assert.equal((await request(undefined, 'POST')).status, 405)
})

test('stream ownership, file identity and the per-owner limit are enforced', async (t) => {
  const { root, file, streams } = await fixture(t, 'source.mp4')
  const first = await streams.open(1, file)
  const other = await streams.open(2, file)
  const status = async (url) => (await streams.handle(new Request(url, { method: 'HEAD' }))).status
  streams.close(2, first.token)
  assert.equal(await status(first.url), 200)
  const retained = await Promise.all(Array.from({ length: 64 }, () => streams.open(1, file)))
  assert.equal(await status(first.url), 404)
  assert.equal(await status(retained.at(-1).url), 200)
  assert.equal(await status(other.url), 200)
  assert.equal(await status(other.url.replace('://stream/', '://wrong/')), 404)
  streams.closeOwner(1)
  assert.equal(await status(retained.at(-1).url), 404)
  assert.equal(await status(other.url), 200)

  await rename(file, join(root, 'renamed.mp4'))
  assert.equal(await status(other.url), 404)
  await symlink(join(root, 'renamed.mp4'), file)
  assert.equal(await status(other.url), 404, 'do not follow a replacement symlink')
  await rm(file)
  await writeFile(file, 'replacement')
  assert.equal(await status(other.url), 404, 'do not serve a replacement file')
  await assert.rejects(
    streams.open(2, file, () => {
      throw new Error('denied')
    }),
    /denied/
  )
  const nonVideo = join(root, 'text.txt')
  await writeFile(nonVideo, 'text')
  await assert.rejects(streams.open(2, nonVideo), /Unsupported video format/)
})

test('video imports copy the file, reject raw clipboard data and use stream previews', async (t) => {
  const { root, file } = await fixture(t, 'A #1.MP4')
  const noteDir = join(root, 'notes')
  await mkdir(noteDir)
  const notePath = join(noteDir, 'Sample.md')
  const sources = [{ kind: 'file', filePath: file }]
  const results = await Promise.all([
    importNoteImages({ notePath, sources }),
    importNoteImages({ notePath, sources })
  ])
  const [a, b] = results.map(({ imported, errors }) => {
    assert.deepEqual(errors, [])
    assert.equal(imported.length, 1)
    return imported[0]
  })
  assert.notEqual(a.assetPath, b.assetPath)
  assert.equal(a.mimeType, 'video/mp4')
  assert.match(a.relativePath, /^\.\/\.maek-assets\/sample-.+\.mp4$/)
  assert.deepEqual(await readFile(a.assetPath), bytes)
  assert.deepEqual(await readFile(b.assetPath), bytes)
  const clipboard = await importNoteImages({
    notePath,
    sources: [{ kind: 'clipboard', fileName: 'clip.mp4', mimeType: 'video/mp4', dataBase64: '' }]
  })
  assert.deepEqual(clipboard.imported, [])
  assert.match(clipboard.errors[0], /Add videos from a file/)
  for (const extension of ['mp4', 'm4v', 'mov', 'webm', 'mkv']) {
    assert.equal(getPreviewFormatFromPath(`clip.${extension}`), 'video')
  }
  const bytePreview = await resolvePreviewSource(file, () => 'video/mp4')
  assert.deepEqual(bytePreview, {
    success: false,
    error: 'Use the media stream to open this file.'
  })
})

test('videos open by any spelling the file system accepts, and only inside the window', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'maek-stream-names-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const workspace = join(root, 'workspace')
  const outside = join(root, 'outside')
  const appData = join(root, 'app-data')
  for (const directory of [workspace, outside, appData]) await mkdir(directory)
  const decomposed = '영상'.normalize('NFD') + '.mp4'
  await writeFile(join(workspace, decomposed), bytes)
  await writeFile(join(workspace, 'clip.mp4'), bytes)
  await writeFile(join(outside, 'secret.mp4'), bytes)
  await symlink(join(outside, 'secret.mp4'), join(workspace, 'link.mp4'))
  const authority = new FileAuthority(appData, [workspace])
  authority.registerWindow(1, workspace)
  const streams = new MediaStreams()
  const open = (filePath) =>
    streams.open(1, filePath, (path) =>
      authorizeMediaPath((target) => authority.check(1, target), filePath, path)
    )

  // Notes are typed in NFC; Hangul names made on macOS are often NFD on disk.
  for (const name of [decomposed, '영상'.normalize('NFC') + '.mp4']) {
    const { url } = await open(join(workspace, name))
    assert.equal((await streams.handle(new Request(url, { method: 'HEAD' }))).status, 200, name)
  }
  const caseInsensitive = await access(join(workspace, 'CLIP.mp4')).then(
    () => true,
    () => false
  )
  if (caseInsensitive) await open(join(workspace, 'Clip.MP4'))
  await assert.rejects(open(join(workspace, 'link.mp4')), /File access is not allowed/)
  await assert.rejects(open(join(outside, 'secret.mp4')), /File access is not allowed/)

  const missing = await open(join(workspace, 'missing.mp4')).catch(describeMediaOpenError)
  assert.equal(missing, 'The video file was not found.')
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'

const { redactPath, scrubText, sanitizeValue, shapeRecord, refill, MAX_RECORD_BYTES } =
  await loadTs('src/main/diagnostics/redact.ts')

test('redactPath reduces absolute paths to a basename', () => {
  assert.equal(redactPath('/Users/me/secret/workspace/note.md'), 'note.md')
  assert.equal(redactPath('C:\\Users\\me\\workspace\\note.md'), 'note.md')
  assert.equal(redactPath('/'), '(root)')
})

test('scrubText removes data URIs and absolute paths and truncates', () => {
  const withData = scrubText('img data:image/png;base64,AAAABBBBCCCC end', 1000)
  assert.ok(!withData.includes('base64,AAAA'), 'base64 payload must be redacted')
  assert.ok(withData.includes('data:<redacted>'))

  const withPath = scrubText('failed reading /Users/me/private/note.md now', 1000)
  assert.ok(!withPath.includes('/Users/me/private'), 'absolute path must not leak')
  assert.ok(withPath.includes('note.md'))

  const long = scrubText('x'.repeat(5000), 100)
  assert.ok(long.length <= 101)
  assert.ok(long.endsWith('…'))
})

test('sanitizeValue redacts known keys recursively', () => {
  const out = sanitizeValue('', {
    category: 'renderer-error',
    filePath: '/abs/path/to/doc.md',
    message: 'boom at /abs/path/to/doc.md',
    nested: { stack: 'at /abs/x/y.js:1:1', url: '/w/space/page.html' }
  })
  assert.equal(out.filePath, 'doc.md')
  assert.ok(!out.message.includes('/abs/path/to'))
  assert.ok(!out.nested.stack.includes('/abs/x'))
  assert.equal(out.nested.url, 'page.html')
})

test('shapeRecord caps oversized records but keeps identifying fields', () => {
  const big = {
    category: 'renderer-error',
    windowId: 7,
    sessionId: 'sess-1',
    message: 'a'.repeat(MAX_RECORD_BYTES * 2)
  }
  const { line, record } = shapeRecord(big, '2026-01-01T00:00:00.000Z')
  assert.ok(line.length <= MAX_RECORD_BYTES + 200)
  assert.equal(record.category, 'renderer-error')
  assert.equal(record.windowId, 7)
  assert.equal(record.sessionId, 'sess-1')
  assert.equal(record.truncated, true)
})

test('refill token bucket respects burst ceiling and rate', () => {
  const state = { tokens: 0, lastRefill: 1000 }
  refill(state, 2000, 20, 60) // 1s elapsed -> +20
  assert.equal(state.tokens, 20)
  refill(state, 100000, 20, 60) // huge gap -> clamp to burst
  assert.equal(state.tokens, 60)
})

test('records bound UTF-8 bytes and omit document payloads and cyclic depth', () => {
  const cycle = { content: 'private note', bytes: [1, 2, 3] }
  cycle.again = cycle
  const { line } = shapeRecord(
    { category: 'renderer-error', message: '界'.repeat(1000), stack: '界'.repeat(2000), cycle },
    'now'
  )
  assert.ok(new TextEncoder().encode(line).byteLength <= MAX_RECORD_BYTES)
  assert.ok(!line.includes('private note'))
  assert.doesNotThrow(() => JSON.parse(line))
})

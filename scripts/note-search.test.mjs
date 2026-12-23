// Find-in-note match ranges over a ProseMirror document.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
import { writeFile, mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

async function load() {
  const outDir = resolve(process.cwd(), 'node_modules/.cache/note-search-test')
  await mkdir(outDir, { recursive: true })
  const result = await build({
    stdin: {
      contents: `
        export { findDocumentMatches, matchIndexFrom } from './src/renderer/features/editor/extensions/search-highlight.ts'
        export { Schema } from '@tiptap/pm/model'
      `,
      resolveDir: process.cwd(),
      loader: 'ts'
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node20'
  })
  const outFile = join(outDir, 'bundle.mjs')
  await writeFile(outFile, result.outputFiles[0].text)
  return import(pathToFileURL(outFile).href)
}

const { findDocumentMatches, matchIndexFrom, Schema } = await load()

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    heading: { group: 'block', content: 'inline*', attrs: { level: { default: 1 } } },
    text: { group: 'inline' },
    hard_break: { group: 'inline', inline: true }
  }
})

const doc = schema.node('doc', null, [
  schema.node('paragraph', null, [schema.text('Hello world, hello Café')]),
  schema.node('heading', { level: 1 }, [schema.text('검색 테스트')]),
  schema.node('paragraph', null, [
    schema.text('line one'),
    schema.node('hard_break'),
    schema.text('one more')
  ])
])

const textOf = (range) => doc.textBetween(range.from, range.to)

test('finds case-insensitive matches with exact document ranges', () => {
  const ranges = findDocumentMatches(doc, 'hello')
  assert.deepEqual(ranges.map(textOf), ['Hello', 'hello'])
})

test('folds diacritics and matches Hangul', () => {
  assert.deepEqual(findDocumentMatches(doc, 'cafe').map(textOf), ['Café'])
  assert.deepEqual(findDocumentMatches(doc, '테스트').map(textOf), ['테스트'])
})

test('matches never span two blocks; empty query finds nothing', () => {
  assert.equal(findDocumentMatches(doc, 'Café 검색').length, 0)
  assert.equal(findDocumentMatches(doc, '   ').length, 0)
})

test('matchIndexFrom picks the first match at or after a position, wrapping', () => {
  const ranges = findDocumentMatches(doc, 'one')
  assert.equal(ranges.length, 2)
  assert.equal(matchIndexFrom(ranges, 0), 0)
  assert.equal(matchIndexFrom(ranges, ranges[0].from + 1), 1)
  assert.equal(matchIndexFrom(ranges, doc.content.size), 0)
})

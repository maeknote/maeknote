// Pure full-document PDF search model: normalization, cross-page matches, cycling.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
import { writeFile, mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

async function loadModel(entry) {
  const outDir = resolve(process.cwd(), 'node_modules/.cache/pdf-search-test')
  await mkdir(outDir, { recursive: true })
  const result = await build({
    entryPoints: [resolve(process.cwd(), entry)],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node20'
  })
  const outFile = join(outDir, 'model.mjs')
  await writeFile(outFile, result.outputFiles[0].text)
  return import(pathToFileURL(outFile).href)
}

const {
  normalizeText,
  findMatches,
  cycleMatchIndex,
  matchStatusLabel,
  buildPageText,
  pageHighlightSegments
} = await loadModel(
  'src/renderer/features/editor/components/preview/pdfSearchModel.ts'
)

const pages = [
  { pageIndex: 0, text: 'The quick brown fox jumps.' },
  { pageIndex: 1, text: 'The lazy dog sleeps. The fox returns.' },
  { pageIndex: 2, text: 'Café crème and naïve façade.' }
]

test('finds a term on the last page not in the initial DOM', () => {
  const matches = findMatches(pages, 'returns')
  assert.equal(matches.length, 1)
  assert.equal(matches[0].pageIndex, 1)
})

test('finds repeated terms in document order', () => {
  const matches = findMatches(pages, 'fox')
  assert.equal(matches.length, 2)
  assert.deepEqual(
    matches.map((m) => m.pageIndex),
    [0, 1]
  )
})

test('case-insensitive by default, case-sensitive on request', () => {
  assert.equal(findMatches(pages, 'the').length, 3) // The x2 p1 + The p0
  assert.equal(findMatches(pages, 'the', { caseSensitive: true }).length, 0)
  assert.equal(findMatches(pages, 'The', { caseSensitive: true }).length, 3)
})

test('diacritics are folded so plain queries match accented text', () => {
  assert.equal(findMatches(pages, 'cafe').length, 1)
  assert.equal(findMatches(pages, 'naive facade').length, 1)
})

test('normalizeWhitespace collapses newlines and runs', () => {
  const wrapped = [{ pageIndex: 0, text: 'hello\n  world' }]
  assert.equal(findMatches(wrapped, 'hello world').length, 0)
  assert.equal(findMatches(wrapped, 'hello world', { normalizeWhitespace: true }).length, 1)
})

test('empty query returns no matches', () => {
  assert.equal(findMatches(pages, '').length, 0)
})

test('cycleMatchIndex wraps forward and backward', () => {
  assert.equal(cycleMatchIndex(-1, 3, 1), 0) // first select -> first
  assert.equal(cycleMatchIndex(-1, 3, -1), 2) // first select backward -> last
  assert.equal(cycleMatchIndex(2, 3, 1), 0) // last -> wrap to first
  assert.equal(cycleMatchIndex(0, 3, -1), 2) // first -> wrap to last
  assert.equal(cycleMatchIndex(0, 0, 1), -1) // no matches
})

test('matchStatusLabel reflects state', () => {
  assert.equal(matchStatusLabel(-1, 0), 'No results')
  assert.equal(matchStatusLabel(2, 12), '3 / 12')
  assert.equal(matchStatusLabel(-1, 1), '1 match')
  assert.equal(matchStatusLabel(-1, 5), '5 matches')
})

test('normalizeText is stable and lowercases by default', () => {
  assert.equal(normalizeText('ÀÉÎ'), 'aei')
  assert.equal(normalizeText('ÀÉÎ', { caseSensitive: true }), 'AEI')
})

test('match offsets point into the original text despite normalization', () => {
  const page = { pageIndex: 0, text: 'Café   crème brûlée' }
  const [match] = findMatches([page], 'creme brulee', { normalizeWhitespace: true })
  assert.equal(page.text.slice(match.start, match.start + match.length), 'crème brûlée')
  const [spaced] = findMatches([page], 'cafe creme', { normalizeWhitespace: true })
  assert.equal(page.text.slice(spaced.start, spaced.start + spaced.length), 'Café   crème')
})

test('decomposed Hangul queries map back to whole syllables', () => {
  const page = { pageIndex: 0, text: '맥노트 검색 테스트' }
  const [match] = findMatches([page], '검색')
  assert.equal(page.text.slice(match.start, match.start + match.length), '검색')
})

test('buildPageText joins items and adds a newline after line ends', () => {
  const page = buildPageText(3, [
    { str: 'Hello ', hasEOL: false },
    { str: 'wor', hasEOL: false },
    { str: 'ld', hasEOL: true },
    { str: 'next line', hasEOL: false }
  ])
  assert.equal(page.text, 'Hello world\nnext line')
  assert.deepEqual(page.itemStarts, [0, 6, 9, 12])
  assert.deepEqual(page.itemEnds, [6, 9, 11, 21])
})

test('highlight segments cover only matched characters, split across items', () => {
  const page = buildPageText(0, [
    { str: 'Hello ', hasEOL: false },
    { str: 'wor', hasEOL: false },
    { str: 'ld', hasEOL: true },
    { str: 'world again', hasEOL: false }
  ])
  const matches = findMatches([page], 'world', { normalizeWhitespace: true })
  assert.equal(matches.length, 2)
  const segments = pageHighlightSegments(
    page,
    matches.map((match, index) => ({ ...match, active: index === 1 }))
  )
  assert.deepEqual(segments, [
    { itemIndex: 1, from: 0, to: 3, active: false },
    { itemIndex: 2, from: 0, to: 2, active: false },
    { itemIndex: 3, from: 0, to: 5, active: true }
  ])
})

test('a match across a line break skips the separator', () => {
  const page = buildPageText(0, [
    { str: 'end of', hasEOL: true },
    { str: 'line here', hasEOL: false }
  ])
  const [match] = findMatches([page], 'of line', { normalizeWhitespace: true })
  assert.deepEqual(pageHighlightSegments(page, [match]), [
    { itemIndex: 0, from: 4, to: 6, active: false },
    { itemIndex: 1, from: 0, to: 4, active: false }
  ])
})

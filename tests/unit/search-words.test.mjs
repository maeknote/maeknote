// Word-by-word (AND) search: shared word rules, file search ranking, list filters, slash menu.

import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import Fuse from 'fuse.js'
import { build } from 'esbuild'
import { loadTs } from '../lib/loadTs.mjs'

const { searchWords, matchesAllWords } = await loadTs('src/shared/searchWords.ts')
const { indexFiles, createFuse, scoreFiles, toFuseQuery, getNameMatchIndices } = await loadTs(
  'src/renderer/features/search/utils/fuzzySearch.ts'
)
// The slash items import UI packages (icons, math block), which loadTs does not
// resolve; bundle only the app code and let Node load the packages.
async function loadSlashItems() {
  // Written under node_modules so the external packages resolve from the repo.
  const outfile = resolve('node_modules/.cache/search-words-test/slashCommandItems.mjs')
  await build({
    entryPoints: [
      resolve('src/renderer/features/editor/extensions/slash-command/slashCommandItems.ts')
    ],
    bundle: true,
    outfile,
    format: 'esm',
    platform: 'node',
    packages: 'external',
    jsx: 'automatic',
    loader: { '.css': 'empty' },
    alias: { '@shared': resolve('src/shared'), '@renderer': resolve('src/renderer') }
  })
  return import(pathToFileURL(outfile).href)
}
const { filterSlashItems, slashQueryShows } = await loadSlashItems()

const file = (parent, name) => ({ id: `${parent}/${name}`, name, parent, isDir: false })
const FILES = [
  file('/w/200_Work_Areas/202_Career', '2026-12-14-palantir-fde-readings.html'),
  file('/w/200_Work_Areas/201_SNU', '2026-11-03-로봇비전-프로젝트-회의록.md'),
  file('/w/notes', '데이터베이스 설계 문서 최종본 v2.md'),
  file('/w/notes', 'Weekly Meeting Notes.md'),
  file('/w/notes', "don't panic!.md"),
  file('/w/notes', 'README.md'),
  file('/w/notes', 'a|b ^c$.md'),
  file('/w/notes', 'Plan.md'),
  file('/w/archive', 'Old plan notes.md')
]
const relative = (f) => f.parent.slice('/w/'.length)
const fuse = createFuse(indexFiles(FILES, relative))
const names = (query) => scoreFiles(fuse, query).map((r) => r.file.name)

test('searchWords normalizes, splits and dedupes', () => {
  assert.deepEqual(searchWords('  Foo   bar\tFOO '), ['foo', 'bar'])
  assert.deepEqual(searchWords('회의록'.normalize('NFD')), ['회의록'])
  assert.deepEqual(searchWords('   '), [])
})

test('matchesAllWords needs every word, each in any of the texts', () => {
  assert.equal(matchesAllWords('Heading 1', searchWords('1 head')), true)
  assert.equal(matchesAllWords(['Bullet List', 'ul'], searchWords('list ul')), true)
  assert.equal(matchesAllWords('Bullet List', searchWords('list table')), false)
  assert.equal(matchesAllWords('로봇비전'.normalize('NFD'), searchWords('비전')), true)
  assert.equal(matchesAllWords('anything', []), true)
})

test('file search: every word, any order, words apart', () => {
  const cases = {
    'fde palantir': '2026-12-14-palantir-fde-readings.html',
    '로봇비전 회의록': '2026-11-03-로봇비전-프로젝트-회의록.md',
    '회의록 로봇비전': '2026-11-03-로봇비전-프로젝트-회의록.md',
    '설계 최종': '데이터베이스 설계 문서 최종본 v2.md',
    'notes meeting': 'Weekly Meeting Notes.md',
    'career palantir': '2026-12-14-palantir-fde-readings.html',
    'palantr fde': '2026-12-14-palantir-fde-readings.html'
  }
  for (const [query, expected] of Object.entries(cases)) {
    assert.equal(names(query)[0], expected, query)
  }
  assert.deepEqual(names('palantir 회의록'), [], 'a word that matches nothing drops the file')
})

test('one-character words match as substrings', () => {
  assert.ok(names('회').includes('2026-11-03-로봇비전-프로젝트-회의록.md'))
  assert.deepEqual(names('로봇 회'), ['2026-11-03-로봇비전-프로젝트-회의록.md'])
})

test('operator characters are literal', () => {
  assert.deepEqual(names('!readme'), ['README.md'], '! is not a negation')
  assert.equal(names('a|b')[0], 'a|b ^c$.md', '| is not an OR')
  assert.equal(names('^c$')[0], 'a|b ^c$.md')
  assert.equal(names("don't")[0], "don't panic!.md")
  assert.equal(names('panic!')[0], "don't panic!.md")
  assert.equal(toFuseQuery(['a|b', 'x']), `"a\\|b" '"x"`)
  assert.deepEqual(names('   '), [])
})

test('a single word ranks exactly as the old single-query search', () => {
  const old = new Fuse(indexFiles(FILES, relative), {
    getFn: (f, path) => (path[0] === 'name' ? f.name : f._path).normalize('NFC'),
    keys: [
      { name: 'name', weight: 0.7 },
      { name: '_path', weight: 0.3 }
    ],
    includeMatches: true,
    includeScore: true,
    threshold: 0.3,
    ignoreLocation: true,
    minMatchCharLength: 2
  })
  for (const query of ['plan', 'notes', 'palantir', '회의록', 'readme', 'meetng']) {
    const before = old.search(query).map((r) => [r.item.id, r.score.toFixed(6)])
    const after = scoreFiles(fuse, query).map((r) => [r.file.id, r.score.toFixed(6)])
    assert.deepEqual(after, before, query)
  }
})

test('highlights cover every matched word', () => {
  const [hit] = scoreFiles(fuse, 'fde palantir')
  const name = hit.file.name
  const marked = getNameMatchIndices(hit.matches).map(([s, e]) => name.slice(s, e))
  assert.ok(
    marked.some((part) => part.includes('palantir')),
    marked.join(',')
  )
  assert.ok(
    marked.some((part) => part.includes('fde')),
    marked.join(',')
  )
})

test('slash menu: words in any order, closes on a leading space or no match', () => {
  const titles = (query) => filterSlashItems(query, {}).map((item) => item.title)
  assert.ok(titles('heading 1').includes('Heading 1'))
  assert.ok(titles('1 heading').includes('Heading 1'))
  assert.ok(!titles('heading 1').includes('Heading 2'))
  assert.ok(titles('').length > 5)
  assert.equal(slashQueryShows('heading 1', {}), true)
  assert.equal(slashQueryShows(' b', {}), false)
  assert.equal(slashQueryShows('h1 hello', {}), false)
  assert.equal(slashQueryShows('', {}), true)
})

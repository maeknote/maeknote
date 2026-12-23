// Frontmatter split/compose (E02) and YAML preservation (E01) contracts:
// src/shared/frontmatter.ts (editor + DB writer) and the properties
// serializer used by the frontmatter panel.

import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { loadTs } from '../lib/loadTs.mjs'

const shared = await loadTs('src/shared/frontmatter.ts')
const { splitMarkdownFile, composeMarkdownFile, patchYamlFields } = shared
const { parseYamlToProperties, serializePropertiesToYaml, createEmptyProperty } = await loadTs(
  'src/renderer/features/editor/utils/yamlProperties.ts',
  { alias: { '@shared': resolve(process.cwd(), 'src/shared') } }
)

const roundTrip = (raw) => {
  const split = splitMarkdownFile(raw)
  return composeMarkdownFile(
    split.frontmatterRaw,
    split.body,
    split.lineEnding,
    split.bodySeparator,
    split.bom
  )
}

// --- E02: separator between the closing fence and the body -------------------

const separatorCases = {
  'LF, no blank line': '---\ntitle: a\n---\nBody\n',
  'LF, one blank line': '---\ntitle: a\n---\n\nBody\n',
  'LF, several blank lines': '---\ntitle: a\n---\n\n\n\nBody\n',
  'CRLF, no blank line': '---\r\ntitle: a\r\n---\r\nBody\r\n',
  'CRLF, one blank line': '---\r\ntitle: a\r\n---\r\n\r\nBody\r\n',
  'CRLF, several blank lines': '---\r\ntitle: a\r\n---\r\n\r\n\r\nBody\r\n',
  'frontmatter only, no newline': '---\ntitle: a\n---',
  'frontmatter only, trailing newline': '---\ntitle: a\n---\n',
  'frontmatter only, CRLF': '---\r\ntitle: a\r\n---\r\n',
  'empty frontmatter': '---\n\n---\nBody',
  'no frontmatter': 'Just a note\n---\nnot a fence\n',
  'body that starts like a fence': '---\na: 1\n---\n---\nnot frontmatter\n'
}

for (const [name, raw] of Object.entries(separatorCases)) {
  test(`unedited file re-composes byte-identically: ${name}`, () => {
    assert.equal(roundTrip(raw), raw)
  })
}

test('a byte order mark before the fence still reads as frontmatter and is kept', () => {
  const raw = '\uFEFF---\ntitle: a\n---\n\nBody\n'
  const split = splitMarkdownFile(raw)
  assert.equal(split.frontmatterRaw, 'title: a')
  assert.equal(split.body, 'Body\n')
  assert.equal(split.bom, '\uFEFF')
  assert.equal(roundTrip(raw), raw)
  // A BOM file without frontmatter is all body; nothing is moved.
  const plain = splitMarkdownFile('\uFEFFJust text\n')
  assert.equal(plain.frontmatterRaw, null)
  assert.equal(plain.body, '\uFEFFJust text\n')
})

test('editing the body keeps the recorded separator', () => {
  const split = splitMarkdownFile('---\ntitle: a\n---\nBody')
  assert.equal(
    composeMarkdownFile(split.frontmatterRaw, 'Edited', split.lineEnding, split.bodySeparator),
    '---\ntitle: a\n---\nEdited'
  )
  // One blank line belongs to the separator; any further ones stay in the body.
  const crlf = splitMarkdownFile('---\r\ntitle: a\r\n---\r\n\r\n\r\nBody')
  assert.equal(crlf.bodySeparator, '\r\n\r\n')
  assert.equal(crlf.body, '\r\nBody')
  assert.equal(
    composeMarkdownFile(
      crlf.frontmatterRaw,
      crlf.body.replace('Body', 'Edited'),
      crlf.lineEnding,
      crlf.bodySeparator
    ),
    '---\r\ntitle: a\r\n---\r\n\r\n\r\nEdited'
  )
})

test('the first body added to a frontmatter-only file gets its own line', () => {
  for (const raw of ['---\ntitle: a\n---', '---\ntitle: a\n---\n']) {
    const split = splitMarkdownFile(raw)
    const out = composeMarkdownFile(
      split.frontmatterRaw,
      'First line',
      split.lineEnding,
      split.bodySeparator
    )
    assert.match(out, /^---\ntitle: a\n---\n+First line$/)
    // And the result splits back into the same parts.
    const again = splitMarkdownFile(out)
    assert.equal(again.frontmatterRaw, 'title: a')
    assert.equal(again.body, 'First line')
  }
  const crlf = splitMarkdownFile('---\r\ntitle: a\r\n---')
  assert.equal(
    composeMarkdownFile(crlf.frontmatterRaw, 'Body', crlf.lineEnding, crlf.bodySeparator),
    '---\r\ntitle: a\r\n---\r\n\r\nBody'
  )
})

test('new frontmatter (no recorded separator) uses one blank line', () => {
  assert.equal(composeMarkdownFile('a: 1', 'Body'), '---\na: 1\n---\n\nBody')
  assert.equal(composeMarkdownFile('a: 1', ''), '---\na: 1\n---')
})

// --- E01: property edits keep everything else --------------------------------

const RICH_YAML = [
  '# heading comment',
  'title: Plan # trailing comment',
  'count: 1',
  'done: true',
  'dates:',
  '  start: 2026-01-01',
  '  end: 2026-02-01',
  'mixed: [1, true, two]',
  'tags:',
  '  - a',
  '  - b',
  "quoted: 'keep quotes'"
].join('\n')

function editOne(raw, key, mutate) {
  const { properties, canEdit } = parseYamlToProperties(raw)
  assert.ok(canEdit)
  return serializePropertiesToYaml(
    properties.map((p) => (p.key === key ? mutate(p) : p)),
    raw
  )
}

test('changing one value leaves nested maps, mixed lists, types and comments intact', () => {
  const out = editOne(RICH_YAML, 'title', (p) => ({ ...p, value: 'Renamed plan' }))
  assert.equal(out, RICH_YAML.replace('title: Plan', 'title: Renamed plan'))
})

test('an untouched edit (same values) changes nothing', () => {
  const { properties } = parseYamlToProperties(RICH_YAML)
  assert.equal(serializePropertiesToYaml(properties, RICH_YAML), RICH_YAML)
})

test('numbers and booleans keep their YAML types when a neighbour changes', () => {
  const out = editOne(RICH_YAML, 'done', (p) => ({ ...p, value: false }))
  assert.match(out, /^count: 1$/m)
  assert.match(out, /^done: false$/m)
  assert.match(out, /^mixed: \[1, true, two\]$/m)
})

test('renaming a key keeps its value, comment and position', () => {
  const out = editOne(RICH_YAML, 'title', (p) => ({ ...p, key: 'name' }))
  assert.equal(out, RICH_YAML.replace('title: Plan', 'name: Plan'))
})

test('deleting a property removes only that pair', () => {
  const { properties } = parseYamlToProperties(RICH_YAML)
  const out = serializePropertiesToYaml(
    properties.filter((p) => p.key !== 'count'),
    RICH_YAML
  )
  assert.equal(out, RICH_YAML.replace('count: 1\n', ''))
})

test('editing a list replaces only that list', () => {
  const out = editOne(RICH_YAML, 'tags', (p) => ({ ...p, value: ['a', 'b', 'c'] }))
  assert.match(out, /tags:\n {2}- a\n {2}- b\n {2}- c/)
  assert.match(out, /dates:\n {2}start: 2026-01-01\n {2}end: 2026-02-01/)
})

test('adding a property appends it and keeps the rest', () => {
  const { properties } = parseYamlToProperties(RICH_YAML)
  const out = serializePropertiesToYaml(
    [...properties, { ...createEmptyProperty(), key: 'status', value: 'open' }],
    RICH_YAML
  )
  assert.equal(out, `${RICH_YAML}\nstatus: open`)
})

test('CRLF frontmatter stays CRLF after an edit', () => {
  const crlf = RICH_YAML.replace(/\n/g, '\r\n')
  const out = editOne(crlf, 'count', (p) => ({ ...p, value: 2 }))
  assert.ok(!/[^\r]\n/.test(out), 'no bare LF')
  assert.equal(out, crlf.replace('count: 1', 'count: 2'))
})

// --- DB writer patch ---------------------------------------------------------

test('patchYamlFields changes one field and keeps comments, order and nested values', () => {
  const out = patchYamlFields(RICH_YAML, { count: 5 })
  assert.equal(out, RICH_YAML.replace('count: 1', 'count: 5'))
  const removed = patchYamlFields(RICH_YAML, { done: undefined })
  assert.equal(removed, RICH_YAML.replace('done: true\n', ''))
  const added = patchYamlFields(RICH_YAML, { status: 'open' })
  assert.equal(added, `${RICH_YAML}\nstatus: open`)
})

test('patchYamlFields keeps a trailing comment on the edited value', () => {
  assert.equal(patchYamlFields('title: Plan # note', { title: 'Next' }), 'title: Next # note')
})

test('patchYamlFields refuses to rewrite YAML it cannot parse', () => {
  assert.throws(() => patchYamlFields('a: [unclosed', { a: 1 }))
})

test('patchYamlFields on a file without frontmatter creates it', () => {
  assert.equal(patchYamlFields(null, { a: 1 }), 'a: 1')
})

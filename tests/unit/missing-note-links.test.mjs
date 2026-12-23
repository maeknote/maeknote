// Missing note links: which file each link resolves to, and which ranges are marked.

import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { Schema } from '@tiptap/pm/model'
import { loadTs } from '../lib/loadTs.mjs'

const { noteLinkTargetPath, collectNoteLinks, missingRanges } = await loadTs(
  'src/renderer/features/editor/utils/noteLinkTargets.ts',
  { alias: { '@renderer': resolve('src/renderer') } }
)

const ROOT = '/w'
const NOTE = '/w/notes/A.md'

test('relative note links resolve against the note folder', () => {
  assert.equal(noteLinkTargetPath('./B.md', NOTE, ROOT), '/w/notes/B.md')
  assert.equal(noteLinkTargetPath('B.md', NOTE, ROOT), '/w/notes/B.md')
  assert.equal(noteLinkTargetPath('../projects/Plan.md', NOTE, ROOT), '/w/projects/Plan.md')
})

test('encoded names, fragments and queries resolve to the file', () => {
  assert.equal(noteLinkTargetPath('./My%20Plan.md', NOTE, ROOT), '/w/notes/My Plan.md')
  assert.equal(noteLinkTargetPath('./%ED%9A%8C%EC%9D%98.md', NOTE, ROOT), '/w/notes/회의.md')
  assert.equal(noteLinkTargetPath('./B.md#Heading', NOTE, ROOT), '/w/notes/B.md')
  assert.equal(noteLinkTargetPath('./B.md?x=1', NOTE, ROOT), '/w/notes/B.md')
})

test('links that are not workspace files are never checked', () => {
  for (const href of [
    'https://example.com',
    'mailto:a@b.c',
    'tel:123',
    'obsidian://open?vault=x',
    'ftp://host/file',
    '#heading',
    ''
  ])
    assert.equal(noteLinkTargetPath(href, NOTE, ROOT), null, href)
})

test('links that leave the workspace or point at its root are never checked', () => {
  assert.equal(noteLinkTargetPath('../../outside.md', NOTE, ROOT), null)
  assert.equal(noteLinkTargetPath('..', NOTE, ROOT), null)
  assert.equal(noteLinkTargetPath('../../w2/B.md', NOTE, ROOT), null)
})

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { content: 'inline*', group: 'block' },
    text: { group: 'inline' }
  },
  marks: {
    link: { attrs: { href: {} } },
    bold: {}
  }
})

function paragraph(...parts) {
  return schema.node(
    'paragraph',
    null,
    parts.map(([text, href, bold]) => {
      const marks = []
      if (href) marks.push(schema.mark('link', { href }))
      if (bold) marks.push(schema.mark('bold'))
      return schema.text(text, marks)
    })
  )
}

test('collectNoteLinks merges the pieces of one link and skips external links', () => {
  const doc = schema.node('doc', null, [
    paragraph(
      ['see ', null],
      ['Pl', './B.md'],
      ['an', './B.md', true],
      [' and ', null],
      ['site', 'https://x.y']
    ),
    paragraph(['C', '../C.md'])
  ])
  const links = collectNoteLinks(doc, NOTE, ROOT)
  assert.deepEqual(links, [
    { from: 5, to: 9, target: '/w/notes/B.md' },
    { from: 20, to: 21, target: '/w/C.md' }
  ])
})

test('two adjacent links to different files stay separate', () => {
  const doc = schema.node('doc', null, [paragraph(['A', './A2.md'], ['B', './B.md'])])
  assert.deepEqual(
    collectNoteLinks(doc, NOTE, ROOT).map((link) => [link.from, link.to]),
    [
      [1, 2],
      [2, 3]
    ]
  )
})

test('missingRanges keeps only links whose target was reported missing', () => {
  const links = [
    { from: 1, to: 3, target: '/w/a.md' },
    { from: 5, to: 7, target: '/w/b.md' },
    { from: 9, to: 11, target: '/w/a.md' }
  ]
  assert.deepEqual(missingRanges(links, ['/w/a.md', '/w/b.md'], [false, true]), [
    { from: 1, to: 3 },
    { from: 9, to: 11 }
  ])
  assert.deepEqual(missingRanges(links, ['/w/a.md', '/w/b.md'], [true, true]), [])
})

const { workspacePathsExist } = await loadTs('src/main/fs/workspacePathsExist.ts')
const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises')
const { tmpdir } = await import('node:os')
const { join } = await import('node:path')

test(
  'openable links accept the filesystem Unicode spelling of the workspace root',
  {
    skip: process.platform !== 'darwin'
  },
  async () => {
    const base = await mkdtemp(join(tmpdir(), 'note-link-'))
    try {
      const root = join(base, '노트'.normalize('NFD'))
      await mkdir(root)
      const file = join(root, 'B.md')
      await writeFile(file, 'note')
      assert.deepEqual(
        await workspacePathsExist(root, [file.normalize('NFC')], {
          match: 'openable'
        }),
        [true]
      )
      const outside = join(base, 'outside.md')
      await writeFile(outside, 'outside')
      assert.deepEqual(await workspacePathsExist(root, [outside], { match: 'openable' }), [false])
      assert.deepEqual(
        await workspacePathsExist(root, [join(root, 'missing.md')], {
          match: 'openable'
        }),
        [false]
      )
    } finally {
      await rm(base, { recursive: true, force: true })
    }
  }
)

// Slides editor kit: Markdown round trip through the app's Tiptap setup
// (separators, comments, images, templates), slide operations, preview.
// Tiptap needs a DOM, so the cases run in a hidden Electron window.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { build } from 'esbuild'

const root = process.cwd()
const run = promisify(execFile)
const require = createRequire(import.meta.url)
const electron = require('electron')

const decks = Object.fromEntries(
  await Promise.all(
    ['blank', 'talk', 'project-update', 'pitch'].map(async (name) => [
      name,
      await readFile(
        join(root, `resources/agent-skills/maek-slides/templates/decks/${name}.md`),
        'utf8'
      )
    ])
  )
)

// Runs in the window: every case returns plain data for the asserts below.
const ENTRY = `
import { Editor } from '@tiptap/core'
import { slidesExtensions } from ${JSON.stringify(resolve(root, 'src/slides-kit/extensions.ts'))}
import * as deck from ${JSON.stringify(resolve(root, 'src/slides-kit/deck.ts'))}
import { renderDeck, deckMeta } from ${JSON.stringify(resolve(root, 'src/slides-kit/preview.ts'))}
import { splitMarkdownFile, composeMarkdownFile } from ${JSON.stringify(resolve(root, 'src/shared/frontmatter.ts'))}

const DECKS = ${JSON.stringify(decks)}

function open(body) {
  const element = document.createElement('div')
  document.body.append(element)
  return new Editor({ element, extensions: slidesExtensions(), content: body })
}
const md = (editor) => editor.storage.markdown.getMarkdown()
function roundTrip(raw) {
  const parts = splitMarkdownFile(raw)
  const editor = open(parts.body)
  const body = md(editor) + '\\n'
  const once = composeMarkdownFile(parts.frontmatterRaw, body, parts.lineEnding, parts.bodySeparator, parts.bom)
  const again = open(splitMarkdownFile(once).body)
  return { once, stable: md(again) + '\\n' === body, separators: editor.getJSON().content.filter((n) => n.type === 'horizontalRule').length }
}

const out = {}
out.templates = Object.fromEntries(Object.entries(DECKS).map(([name, raw]) => [name, { ...roundTrip(raw), slides: renderDeck(raw).length }]))
out.comments = roundTrip('---\\nmarp: true\\n---\\n\\n<!-- _class: lead -->\\n\\n# Title\\n\\n---\\n\\n## Two\\n\\nText <!-- inline note --> here.\\n\\n<!--\\nSpeaker notes\\nline two\\n-->\\n').once
out.image = roundTrip('# One\\n\\n![pic](./p.png)\\n\\n---\\n\\n## Two\\n').once
out.media = ['![0704](./a.png "1.5")', '![true](2024)', '![a](a.png) ![b](b.png)', 'Before ![a](a.png) after', '[![build](badge.svg)](https://example.com) Status'].map((source) => {
  try { return md(open(source)) } catch (error) { return String(error) }
})
out.mediaPreview = renderDeck('![a](a.png) ![clip](clip.mp4)')[0].html
out.split = deck.splitSlides('# A\\n\\n\`\`\`\\n---\\n\`\`\`\\n\\n---\\n\\n## B\\n***\\n## C')

// Slide operations on "A | B | C"
const ops = {}
const start = '# A\\n\\n---\\n\\n## B\\n\\n---\\n\\n## C'
let editor = open(start)
deck.goToSlide(editor, 1)
ops.current = deck.currentSlide(editor)
deck.addSlide(editor)
editor.commands.insertContent('New')
ops.added = md(editor)
editor.commands.undo(); editor.commands.undo()
ops.undone = md(editor)
editor = open(start); deck.duplicateSlide(editor, 0); ops.duplicated = md(editor)
editor = open(start); deck.moveSlide(editor, 1, 0); ops.movedDown = md(editor)
editor = open(start); deck.moveSlide(editor, -1, 2); ops.movedUp = md(editor)
editor = open(start); deck.moveSlide(editor, -1, 0); ops.movedNowhere = md(editor)
editor = open(start); deck.deleteSlide(editor, 1); ops.deletedMiddle = md(editor)
editor = open(start); deck.deleteSlide(editor, 0); ops.deletedFirst = md(editor)
editor = open('# Only'); deck.deleteSlide(editor, 0); ops.deletedLast = md(editor)
out.ops = ops

const preview = renderDeck(DECKS.talk)
out.preview = { count: preview.length, titles: preview.map((slide) => slide.title), first: preview[0].html, meta: deckMeta(DECKS.talk), fourThree: deckMeta('---\\nsize: 4:3\\n---\\n# x') }
window.__result = out
`

async function runCases() {
  const dir = await mkdtemp(join(tmpdir(), 'maek-slides-test-'))
  try {
    const bundle = join(dir, 'bundle.js')
    await build({
      stdin: { contents: ENTRY, resolveDir: root, loader: 'ts' },
      bundle: true,
      format: 'iife',
      platform: 'browser',
      outfile: bundle,
      loader: { '.md': 'text' },
      logLevel: 'error'
    })
    const { stdout } = await run(electron, [resolve(root, 'tests/lib/runInWindow.cjs'), bundle], {
      maxBuffer: 16 * 1024 * 1024
    })
    const result = JSON.parse(
      stdout
        .slice(stdout.indexOf('@@RESULT@@') + 10)
        .trim()
        .split('\n')[0]
    )
    if (result.error) throw new Error(result.error)
    return result
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const result = await runCases()

test('the committed kit is built from the current sources', async () => {
  await run(process.execPath, [join(root, 'scripts/build-slides-kit.mjs'), '--check'])
})

test('templates survive the editor: separators kept, second save identical', () => {
  for (const [name, { once, stable, separators, slides }] of Object.entries(result.templates)) {
    assert.equal(stable, true, `${name} is stable after a second save`)
    assert.equal(separators, slides - 1, `${name}: one separator between slides`)
    assert.equal(once, decks[name], `${name} is unchanged by an open and save`)
  }
})

test('HTML comments (Marp directives, speaker notes) are kept verbatim', () => {
  assert.match(result.comments, /<!-- _class: lead -->/)
  assert.match(result.comments, /Text <!-- inline note --> here\./)
  assert.match(result.comments, /<!--\nSpeaker notes\nline two\n-->/)
})

test('an image at the end of a slide keeps the separator on its own line', () => {
  assert.match(result.image, /!\[pic\]\(\.\/p\.png\)\n\n---\n\n## Two/)
})

test('splitting ignores --- inside fenced code', () => {
  assert.deepEqual(result.split, ['# A\n\n```\n---\n```', '## B', '## C'])
})

test('slide operations: add, undo, duplicate, move, delete', () => {
  const { ops } = result
  assert.equal(ops.current, 1)
  assert.equal(ops.added, '# A\n\n---\n\n## B\n\n---\n\n## New\n\n---\n\n## C')
  assert.equal(ops.undone, '# A\n\n---\n\n## B\n\n---\n\n## C')
  assert.equal(ops.duplicated, '# A\n\n---\n\n# A\n\n---\n\n## B\n\n---\n\n## C')
  assert.equal(ops.movedDown, '## B\n\n---\n\n# A\n\n---\n\n## C')
  assert.equal(ops.movedUp, '# A\n\n---\n\n## C\n\n---\n\n## B')
  assert.equal(ops.movedNowhere, '# A\n\n---\n\n## B\n\n---\n\n## C')
  assert.equal(ops.deletedMiddle, '# A\n\n---\n\n## C')
  assert.equal(ops.deletedFirst, '## B\n\n---\n\n## C')
  assert.equal(ops.deletedLast, '')
})

test('preview: one card per slide, title slides, deck settings', () => {
  const { preview } = result
  assert.equal(preview.count, 7)
  assert.deepEqual(preview.titles, [true, false, false, false, false, false, true])
  assert.match(preview.first, /<h1>Talk title<\/h1>/)
  assert.deepEqual(preview.meta, { title: 'Talk title', paginate: true, width: 1280, height: 720 })
  assert.equal(preview.fourThree.width, 960)
})

test('media rows, linked images and string attributes survive a save', () => {
  assert.deepEqual(result.media, [
    '![0704](./a.png "1.5")',
    '![true](2024)',
    '![a](a.png) ![b](b.png)',
    'Before ![a](a.png) after',
    '[![build](badge.svg)](https://example.com) Status'
  ])
  assert.match(result.mediaPreview, /<p class="maek-media-row">/)
  assert.match(result.mediaPreview, /<video[^>]+src="clip.mp4"[^>]+controls/)
})

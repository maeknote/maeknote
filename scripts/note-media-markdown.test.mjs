import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { build } from 'esbuild'

const electron = createRequire(import.meta.url)('electron')
const cases = [
  '![0704](./a.png "1.5")',
  '![1.5](./a.png)',
  '![true](./a.png "0704")',
  '![false](./a.png "false")',
  '![-3](./a.png)',
  '![0](2024 "0")',
  '![x](false)',
  '![a](./a.png) ![b](./b.png) ![c](./c.png)',
  'Before ![icon](./a.png) after',
  '[![build](./badge.svg)](https://example.com) Status',
  '![a](./a.png)\n\n---\n\n## Next',
  '![clip](./.maek-assets/c.mp4)',
  '![a](./a.png)\n![b](./b.png)',
  'Text ![a](./a.png)\n![b](./b.png) text',
  '[Before\n![a](./a.png)\nafter](https://example.com)',
  // A relative path with a hyphen looks like a URL scheme; the link must survive.
  '[Guide](docs/design-docs/file-authority.md) and [page](mockups/split-view.html)',
  '[site](https://example.com "Title here")'
]

const entry = `
import { Editor } from '@tiptap/core'
import { getEditorExtensions } from './src/renderer/features/editor/extensions'
import { slidesExtensions } from './src/slides-kit/extensions'

function withEditor(extensions, content, read) {
  const element = document.createElement('div')
  document.body.append(element)
  const editor = new Editor({ element, extensions: extensions(), content })
  try { return read(editor) } finally { editor.destroy(); element.remove() }
}

const markdown = (editor) => editor.storage.markdown.getMarkdown()
const firstMedia = (editor) => {
  let attrs
  editor.state.doc.descendants((node) => {
    if (!attrs && ['image', 'inlineImage'].includes(node.type.name)) attrs = node.attrs
  })
  return attrs
}
const payload = { type: 'doc', content: [
  { type: 'image', attrs: { src: 2024, alt: 704, title: false } },
  { type: 'paragraph', content: [
    { type: 'text', text: 'Start ' },
    { type: 'inlineImage', attrs: { src: './x.png', alt: false, title: 0 } }
  ] }
] }
function finishMediaSyntax(extensions, prefix) {
  const content = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: prefix + '![0704](./x.png' }
  ] }] }
  return withEditor(extensions, content, (editor) => {
    const { view, state } = editor
    const pos = state.doc.content.size - 1
    editor.commands.setTextSelection(pos)
    const handled = view.someProp('handleTextInput', handle => handle(view, pos, pos, ')'))
    if (!handled) throw new Error('Media input was not handled: ' + JSON.stringify(view.state.doc.toJSON()))
    return view.state.doc.firstChild.toJSON()
  })
}
const paste = '<p>see <img src="./i.png" data-inline> here</p><video src="./c.mp4"></video>'
window.__result = Object.fromEntries(Object.entries({
  app: () => getEditorExtensions({notePath: '/workspace/note.md'}),
  slides: slidesExtensions
}).map(([name, extensions]) => [name, {
  roundTrips: ${JSON.stringify(cases)}.map((source) => {
    const { saved, attrs } = withEditor(extensions, source, editor => ({
      saved: markdown(editor),
      attrs: firstMedia(editor)
    }))
    return { saved, attrs, stable: withEditor(extensions, saved, markdown) === saved }
  }),
  json: withEditor(extensions, payload, markdown),
  standaloneInput: finishMediaSyntax(extensions, ''),
  mixedInput: finishMediaSyntax(extensions, 'Before '),
  repeatedParser: withEditor(extensions, '', (editor) => {
    const { parser } = editor.storage.markdown
    const row = '![a](./a.png) ![b](./b.png)'
    parser.parse(row)
    parser.parse(row)
    return parser.md.render(row)
  }),
  pasted: withEditor(extensions, '', editor => {
    editor.view.pasteHTML(paste)
    return { nodes: editor.getJSON().content, markdown: markdown(editor) }
  })
}]))
`

test('app and slides preserve numeric media attributes, rows, links and video embeds', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'maek-note-media-'))
  try {
    const bundle = join(directory, 'bundle.js')
    await build({
      stdin: { contents: entry, resolveDir: process.cwd() },
      bundle: true,
      platform: 'browser',
      format: 'iife',
      jsx: 'automatic',
      loader: { '.css': 'empty', '.md': 'text' },
      alias: { '@shared': resolve('src/shared'), '@renderer': resolve('src/renderer') },
      logLevel: 'error',
      outfile: bundle
    })
    const { stdout } = await promisify(execFile)(electron, [
      resolve('scripts/lib/runInWindow.cjs'),
      bundle,
      `--user-data-dir=${join(directory, 'profile')}`
    ])
    const result = JSON.parse(stdout.split('@@RESULT@@')[1].trim().split('\n')[0])
    assert.equal(result.error, undefined, result.error)
    const expected = [
      ...cases.slice(0, -5),
      '![a](./a.png)\n\n![b](./b.png)',
      'Text ![a](./a.png) ![b](./b.png) text',
      '[Before ![a](./a.png) after](https://example.com)',
      ...cases.slice(-2)
    ]
    for (const [
      name,
      { roundTrips, json, pasted, standaloneInput, mixedInput, repeatedParser }
    ] of Object.entries(result)) {
      assert.equal(standaloneInput.type, 'image', name)
      assert.equal(standaloneInput.attrs.alt, '0704', name)
      assert.equal(mixedInput.content[0].text, 'Before ', name)
      assert.equal(mixedInput.content[1].type, 'inlineImage', name)
      assert.equal(mixedInput.content[1].attrs.alt, '0704', name)
      assert.match(repeatedParser, /<p class="maek-media-row">/, name)
      assert.deepEqual(
        roundTrips.map(({ saved }) => saved),
        expected,
        name
      )
      assert.ok(
        roundTrips.every(({ stable }) => stable),
        name
      )
      assert.deepEqual(
        roundTrips.slice(0, 7).map(({ attrs }) => [attrs.src, attrs.alt, attrs.title]),
        [
          ['./a.png', '0704', '1.5'],
          ['./a.png', '1.5', null],
          ['./a.png', 'true', '0704'],
          ['./a.png', 'false', 'false'],
          ['./a.png', '-3', null],
          ['2024', '0', '0'],
          ['false', 'x', null]
        ],
        name
      )
      assert.equal(json, '![704](2024 "false")\n\nStart ![false](./x.png "0")', name)
      assert.equal(pasted.markdown, 'see ![](./i.png) here\n\n![](./c.mp4)', name)
      assert.equal(pasted.nodes[0].content[1].type, 'inlineImage', name)
      assert.equal(pasted.nodes[1].type, 'image', name)
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

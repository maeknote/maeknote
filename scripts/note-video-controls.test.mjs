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

// Both editors get a real video and real mouse input. Scrubbing the timeline
// must seek, and must not leave a node drag behind that a later drop applies.
const entry = `
import { createElement, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { Editor } from '@tiptap/core'
import { EditorContent, useEditor } from '@tiptap/react'
import { getEditorExtensions } from './src/renderer/features/editor/extensions'
import { slidesExtensions, videoControlEvents } from './src/slides-kit/extensions'
const url = 'test-media://fixture/scrub.mp4'
window.api = {
  openMediaStream: async () => ({ success: true, token: 'token', url, mime: 'video/mp4', size: 0 }),
  closeMediaStream: async () => {}
}
const dragstarts = []
window.addEventListener('dragstart', (event) => {
  dragstarts.push(event.defaultPrevented)
  // Keep the run from entering an OS drag loop if a handler let it through.
  event.preventDefault()
})

async function waitFor(read) {
  for (let i = 0; i < 400; i += 1) {
    const value = read()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error('Timed out waiting for the editor video')
}

function AppEditor({ onEditor }) {
  const editor = useEditor({
    extensions: getEditorExtensions({ notePath: '/workspace/note.md' }),
    content: '![clip](./clip.mp4)\\n\\nhello world'
  })
  useEffect(() => { if (editor) onEditor(editor) }, [editor])
  return createElement(EditorContent, { editor })
}

const editors = {
  app: (element) => new Promise((resolve) => {
    createRoot(element).render(createElement(AppEditor, { onEditor: resolve }))
  }),
  slides: async (element) => new Editor({
    element,
    extensions: slidesExtensions(),
    content: '![clip](' + url + ')\\n\\nhello world',
    editorProps: { handleDOMEvents: videoControlEvents }
  })
}

let current
window.__scrub = {
  cases: Object.keys(editors),
  async prepare(name) {
    document.body.replaceChildren()
    dragstarts.length = 0
    const element = document.createElement('div')
    element.style.width = '1400px'
    document.body.append(element)
    const editor = await editors[name](element)
    const video = await waitFor(() => {
      const found = element.querySelector('video')
      return found && found.readyState >= 1 ? found : null
    })
    video.style.cssText = 'display:block;width:640px;height:360px'
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    current = { editor, video }
    const box = video.getBoundingClientRect()
    return { x0: box.left + box.width * 0.3, x1: box.left + box.width * 0.8, y: box.bottom - 22 }
  },
  finish() {
    const { editor, video } = current
    const result = {
      time: video.currentTime,
      duration: video.duration,
      dragstarts: [...dragstarts],
      staleDrag: !!editor.view.dragging
    }
    const paragraph = [...editor.view.dom.querySelectorAll('p')].find((p) => p.textContent === 'hello world')
    const box = paragraph.getBoundingClientRect()
    const data = new DataTransfer()
    data.setData('text/plain', 'dropped')
    paragraph.dispatchEvent(new DragEvent('drop', {
      dataTransfer: data,
      clientX: box.right - 2,
      clientY: box.top + box.height / 2,
      bubbles: true,
      cancelable: true
    }))
    result.afterDrop = editor.storage.markdown.getMarkdown()
    return result
  }
}
`

test('scrubbing an embedded video seeks without dragging the video node', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'maek-video-controls-'))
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
      define: { 'process.env.NODE_ENV': '"production"' },
      logLevel: 'error',
      outfile: bundle
    })
    const { stdout } = await promisify(execFile)(electron, [
      resolve('scripts/lib/runVideoScrub.cjs'),
      bundle,
      `--user-data-dir=${join(directory, 'profile')}`
    ])
    const result = JSON.parse(stdout.split('@@RESULT@@')[1].trim().split('\n')[0])
    assert.equal(result.error, undefined, result.error)
    for (const [name, outcome] of Object.entries(result)) {
      assert.ok(outcome.time > outcome.duration * 0.5, `${name} seeks: ${JSON.stringify(outcome)}`)
      assert.ok(
        outcome.dragstarts.every((prevented) => prevented),
        `${name} cancels the native drag: ${JSON.stringify(outcome)}`
      )
      assert.equal(
        outcome.staleDrag,
        false,
        `${name} keeps no node drag: ${JSON.stringify(outcome)}`
      )
      assert.match(outcome.afterDrop, /^!\[clip\]\(.+\)\n\nhello worlddropped$/, name)
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

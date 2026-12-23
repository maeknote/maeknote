// PDFs that need a file from pdfjs-dist while they are drawn: Korean text without an embedded font
// (character maps) and a JPEG 2000 image (decoder). Without those files both pages stay white.
import { cp } from 'node:fs/promises'
import { resolve } from 'node:path'
import { runBuiltApp } from '../lib/builtApp.mjs'

const files = ['korean-text.pdf', 'jpeg2000-image.pdf']

/** Evaluated in the page: how many pixels of the largest canvas are not white. */
const inkPixels = `(() => {
  const canvas = [...document.querySelectorAll('canvas')]
    .sort((a, b) => b.width * b.height - a.width * a.height)[0]
  if (!canvas?.width) return 0
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
  let ink = 0
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] && data[i + 1] < 128) ink++
  return ink
})()`

await runBuiltApp('pdf-assets', {
  prepare: (workspace) =>
    cp(resolve(import.meta.dirname, '../fixtures/pdf'), workspace, { recursive: true }),
  tabs: files.map((name) => ({ name, viewKind: 'preview' })),
  data: { files, inkPixels },
  async main({ page, until, files, inkPixels }) {
    for (const name of files) {
      const tab = `document.querySelector('[role="tab"][aria-label="${name}"]')`
      await until(`!!${tab}`)
      await page(`${tab}.click()`)
      await until(`${inkPixels} > 1000`, `${name} is still white`)
      console.log(`PASS: ${name} is drawn`)
    }
  }
})

// Render-generation guard: a stale (cancelled / lower-scale) PDF render must
// never win over a newer one. This is the core of the blank-on-zoom fix.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
import { writeFile, mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

async function loadModel(entry) {
  const outDir = resolve(process.cwd(), 'node_modules/.cache/pdf-generation-test')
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

const { RenderGeneration, previewScaleRatio } = await loadModel(
  'src/renderer/features/editor/components/preview/pdfRenderGeneration.ts'
)

test('a new attempt invalidates the previous generation', () => {
  const gen = new RenderGeneration()
  const first = gen.next()
  assert.equal(gen.isCurrent(first), true)
  const second = gen.next()
  // The first (e.g. a slow low-scale render) is now stale and must not paint.
  assert.equal(gen.isCurrent(first), false)
  assert.equal(gen.isCurrent(second), true)
})

test('latest reflects the most recent attempt', () => {
  const gen = new RenderGeneration()
  gen.next()
  gen.next()
  const third = gen.next()
  assert.equal(gen.latest, third)
})

test('stale render landing out of order cannot become current again', () => {
  const gen = new RenderGeneration()
  const a = gen.next() // zoom 100%
  const b = gen.next() // zoom 120% supersedes
  // Simulate the 100% render finishing after the 120% one started.
  assert.equal(gen.isCurrent(a), false)
  assert.equal(gen.isCurrent(b), true)
})

test('previewScaleRatio stretches the last canvas to the requested scale', () => {
  assert.equal(previewScaleRatio(1, 2), 2)
  assert.equal(previewScaleRatio(2, 1), 0.5)
  assert.equal(previewScaleRatio(1.5, 1.5), 1)
})

test('previewScaleRatio is safe for an unrendered (zero) scale', () => {
  assert.equal(previewScaleRatio(0, 1.5), 1)
})

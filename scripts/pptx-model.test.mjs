// Pure PPTX placeholder-inheritance model: the fix for "slide read but blank".
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve, join, basename, extname } from 'node:path'
import { writeFile, mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

async function loadModel(entry) {
  const outDir = resolve(process.cwd(), 'node_modules/.cache/pptx-model-test')
  await mkdir(outDir, { recursive: true })
  const result = await build({
    entryPoints: [resolve(process.cwd(), entry)],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node20'
  })
  // One file per entry: a shared name would hit Node's import cache.
  const outFile = join(outDir, `${basename(entry, extname(entry))}.mjs`)
  await writeFile(outFile, result.outputFiles[0].text)
  return import(pathToFileURL(outFile).href)
}

const { placeholderMatches, resolveTransform } = await loadModel(
  'src/renderer/features/editor/components/preview/pptxModel.ts'
)

const BOX = { x: 100, y: 200, cx: 3000, cy: 1500 }

test('a shape with its own xfrm keeps it (no inheritance)', () => {
  const shape = { ph: { type: 'title' }, xfrm: BOX }
  assert.deepEqual(resolveTransform(shape, []), BOX)
})

test('a shape without xfrm inherits from the matching layout placeholder', () => {
  const shape = { ph: { type: 'title' }, xfrm: null }
  const layout = [{ ph: { type: 'title' }, xfrm: BOX }]
  assert.deepEqual(resolveTransform(shape, [layout]), BOX)
})

test('inheritance falls through layout to master when layout lacks geometry', () => {
  const shape = { ph: { type: 'body', idx: '1' }, xfrm: null }
  const layout = [{ ph: { type: 'body', idx: '1' }, xfrm: null }]
  const master = [{ ph: { type: 'body', idx: '1' }, xfrm: BOX }]
  assert.deepEqual(resolveTransform(shape, [layout, master]), BOX)
})

test('returns null when nothing in the chain provides geometry', () => {
  const shape = { ph: { type: 'title' }, xfrm: null }
  assert.equal(resolveTransform(shape, [[], []]), null)
})

test('title and ctrTitle are matched as the same placeholder', () => {
  assert.equal(placeholderMatches({ type: 'title' }, { type: 'ctrTitle' }), true)
})

test('subTitle inherits from the generic body placeholder', () => {
  const shape = { ph: { type: 'subTitle' }, xfrm: null }
  const layout = [{ ph: {}, xfrm: BOX }] // generic body, no type
  assert.deepEqual(resolveTransform(shape, [layout]), BOX)
})

test('placeholder idx must match before type', () => {
  assert.equal(placeholderMatches({ type: 'body', idx: '1' }, { type: 'body', idx: '2' }), false)
  assert.equal(placeholderMatches({ type: 'body', idx: '1' }, { type: 'body', idx: '1' }), true)
  // Missing idx defaults to 0.
  assert.equal(placeholderMatches({ type: 'body' }, { type: 'body', idx: '0' }), true)
})

test('a non-matching placeholder is not inherited from', () => {
  const shape = { ph: { type: 'title' }, xfrm: null }
  const layout = [{ ph: { type: 'body' }, xfrm: BOX }]
  assert.equal(resolveTransform(shape, [layout]), null)
})

const { resolveZipPath } = await loadModel(
  'src/renderer/features/editor/components/preview/utils.ts'
)

test('relative relationship targets resolve against the owning part folder', () => {
  assert.equal(resolveZipPath('ppt/presentation.xml', 'slides/slide1.xml'), 'ppt/slides/slide1.xml')
  assert.equal(
    resolveZipPath('ppt/slides/slide2.xml', '../media/image1.png'),
    'ppt/media/image1.png'
  )
})

test('absolute relationship targets resolve from the package root', () => {
  // Open XML SDK writers emit package-absolute targets.
  assert.equal(
    resolveZipPath('ppt/presentation.xml', '/ppt/slides/slide1.xml'),
    'ppt/slides/slide1.xml'
  )
  assert.equal(
    resolveZipPath('ppt/slides/slide2.xml', '/ppt/media/image.png'),
    'ppt/media/image.png'
  )
})

const { applyColorModifiers } = await loadModel(
  'src/renderer/features/editor/components/preview/pptxColor.ts'
)
const { presetGeometry, autoNumberLabel, normalizeBulletChar } = await loadModel(
  'src/renderer/features/editor/components/preview/pptxGeometry.ts'
)

test('theme color modifiers match PowerPoint swatches', () => {
  // Office accent1 "darker 25%" and white "darker 15%".
  assert.equal(applyColorModifiers('4472C4', [{ name: 'lumMod', value: 0.75 }]), '#2F5597')
  assert.equal(applyColorModifiers('FFFFFF', [{ name: 'lumMod', value: 0.85 }]), '#D9D9D9')
  // accent1 "lighter 40%" = lumMod 60% + lumOff 40%.
  assert.equal(
    applyColorModifiers('4472C4', [
      { name: 'lumMod', value: 0.6 },
      { name: 'lumOff', value: 0.4 }
    ]),
    '#8FAADC'
  )
  assert.equal(
    applyColorModifiers('FF0000', [{ name: 'alpha', value: 0.5 }]),
    'rgba(255, 0, 0, 0.5)'
  )
  assert.equal(applyColorModifiers('not-a-color', []), null)
})

test('preset geometry draws closed shapes and open connectors', () => {
  assert.deepEqual(presetGeometry('rect', 10, 20), { d: 'M0 0 L10 0 L10 20 L0 20 Z', closed: true })
  assert.equal(presetGeometry('ellipse', 10, 20).closed, true)
  // Lines keep zero-height boxes (horizontal rules).
  assert.deepEqual(presetGeometry('line', 50, 0), { d: 'M0 0 L50 0', closed: false })
  assert.equal(presetGeometry('straightConnector1', 0, 30).closed, false)
  // Area shapes with no area are dropped.
  assert.equal(presetGeometry('ellipse', 0, 10), null)
  // Arrow head length comes from adj2 against the shorter side.
  assert.match(presetGeometry('rightArrow', 100, 20).d, /L90 0 L100 10 L90 20/)
  // Unknown presets fall back to their bounding box.
  assert.equal(presetGeometry('cloudCallout', 10, 10).d, 'M0 0 L10 0 L10 10 L0 10 Z')
})

test('auto-number labels follow the OOXML scheme name', () => {
  assert.equal(autoNumberLabel('arabicPeriod', 3), '3.')
  assert.equal(autoNumberLabel('arabicParenR', 2), '2)')
  assert.equal(autoNumberLabel('alphaLcParenBoth', 28), '(ab)')
  assert.equal(autoNumberLabel('romanUcPeriod', 4), 'IV.')
  assert.equal(autoNumberLabel('circleNumDbPlain', 5), '5.')
})

test('symbol-font bullets map to drawable glyphs', () => {
  assert.equal(normalizeBulletChar('•', 'Arial'), '•')
  assert.equal(normalizeBulletChar('§', 'Wingdings'), '▪')
  assert.equal(normalizeBulletChar('Ø', 'Wingdings'), '➢')
  assert.equal(normalizeBulletChar('', null), '•')
  assert.equal(normalizeBulletChar('–', null), '–')
})

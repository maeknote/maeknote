// Heading section index and fold plugin (stage 3 of the resize/memory plan).
//
// The per-document block index must give the same sections as the previous
// per-heading scan, and the plugin must reuse decorations and fold positions
// when a transaction changes neither the document nor the folds.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadTs } from './lib/loadTs.mjs'

const lib = await loadTs('scripts/fixtures/heading/entry.ts')
const { schema, sectionRanges, plugin, EditorState, TextSelection } = lib

function makeDoc(spec) {
  return schema.node(
    'doc',
    null,
    spec.map((item) =>
      item.startsWith('h')
        ? schema.node('heading', { level: Number(item[1]) }, schema.text(item))
        : schema.node('paragraph', null, schema.text(item))
    )
  )
}

// Reference: the scan the app used before the index (one pass per heading).
function referenceSection(doc, headingPos) {
  const blocks = []
  doc.forEach((node, offset) => blocks.push({ node, from: offset, to: offset + node.nodeSize }))
  const index = blocks.findIndex((block) => block.from === headingPos)
  if (index === -1) return null
  const level = blocks[index].node.type.name === 'heading' ? blocks[index].node.attrs.level : null
  if (!level || level > 3) return null
  const content = []
  for (let next = index + 1; next < blocks.length; next += 1) {
    const block = blocks[next]
    if (block.node.type.name === 'heading' && block.node.attrs.level <= level) break
    content.push([block.from, block.to])
  }
  return content
}

function randomSpec(seed, length) {
  let value = seed
  const random = () => {
    value = (value * 1103515245 + 12345) % 2147483648
    return value / 2147483648
  }
  return Array.from({ length }, (_, index) => {
    const roll = random()
    return roll < 0.15
      ? `h1-${index}`
      : roll < 0.3
        ? `h2-${index}`
        : roll < 0.45
          ? `h3-${index}`
          : `p-${index}`
  })
}

test('section index matches the per-heading scan', () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const doc = makeDoc(randomSpec(seed, 60))
    doc.forEach((_node, offset) => {
      const expected = referenceSection(doc, offset)
      const actual = sectionRanges.getHeadingSectionRange(doc, offset)
      if (expected === null) {
        assert.equal(actual, null, `seed ${seed} pos ${offset}`)
        assert.equal(sectionRanges.isHeadingSectionStart(doc, offset), false)
        return
      }
      assert.deepEqual(
        actual.contentBlocks.map((block) => [block.from, block.to]),
        expected,
        `seed ${seed} pos ${offset}`
      )
      assert.equal(sectionRanges.isHeadingSectionStart(doc, offset), true)
    })
    assert.equal(sectionRanges.getHeadingSectionRange(doc, 1), null, 'non-block position')
  }
})

test('block index is cached per document', () => {
  const doc = makeDoc(['h1-a', 'p-b', 'h2-c', 'p-d'])
  assert.equal(sectionRanges.getTopLevelBlocks(doc), sectionRanges.getTopLevelBlocks(doc))
  const other = makeDoc(['h1-a', 'p-b', 'h2-c', 'p-d'])
  assert.notEqual(sectionRanges.getTopLevelBlocks(doc), sectionRanges.getTopLevelBlocks(other))
})

function createState(spec) {
  return EditorState.create({ schema, doc: makeDoc(spec), plugins: [plugin()] })
}

const pluginState = (state) => lib.HEADING_TOGGLE_PLUGIN_KEY.getState(state)

test('selection-only transactions reuse decorations and folds', () => {
  let state = createState(['h1-a', 'p-b', 'h2-c', 'p-d', 'h1-e', 'p-f'])
  const before = pluginState(state)
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 3)))
  assert.equal(pluginState(state), before, 'plugin state identity kept')
  assert.equal(pluginState(state).decorations, before.decorations)
})

test('toggle, edit mapping, and restore update folds and decorations', () => {
  let state = createState(['h1-a', 'p-b', 'h2-c', 'p-d', 'h1-e', 'p-f'])
  const headingC = sectionRanges.getTopLevelBlocks(state.doc)[2].from
  state = state.apply(
    state.tr.setMeta(lib.HEADING_TOGGLE_PLUGIN_KEY, { type: 'toggle', headingPos: headingC })
  )
  const folded = pluginState(state)
  assert.deepEqual(folded.collapsedHeadingPositions, [headingC])
  const hidden = folded.decorations
    .find()
    .filter((decoration) => decoration.spec.hiddenByHeading !== undefined)
  assert.equal(hidden.length, 1, 'one hidden paragraph under h2-c')

  // Insert text before the folded heading; the fold follows the heading.
  state = state.apply(state.tr.insertText('XY', 1))
  const mapped = pluginState(state)
  assert.deepEqual(mapped.collapsedHeadingPositions, [headingC + 2])
  assert.notEqual(mapped.decorations, folded.decorations, 'decorations rebuilt for new doc')
  const hiddenAfter = mapped.decorations
    .find()
    .filter((decoration) => decoration.spec.hiddenByHeading !== undefined)
  assert.equal(hiddenAfter[0].from, sectionRanges.getTopLevelBlocks(state.doc)[3].from)

  // An edit after the fold keeps the same positions array.
  const tailPos = state.doc.content.size - 2
  const positions = pluginState(state).collapsedHeadingPositions
  state = state.apply(state.tr.insertText('Z', tailPos))
  assert.equal(pluginState(state).collapsedHeadingPositions, positions)

  // Deleting the folded heading drops the fold.
  const blocks = sectionRanges.getTopLevelBlocks(state.doc)
  state = state.apply(state.tr.delete(blocks[2].from, blocks[2].to))
  assert.deepEqual(pluginState(state).collapsedHeadingPositions, [])

  // Restore keeps only valid heading positions.
  const valid = sectionRanges.getTopLevelBlocks(state.doc)[0].from
  state = state.apply(
    state.tr.setMeta(lib.HEADING_TOGGLE_PLUGIN_KEY, {
      type: 'restore',
      folds: [{ headingPos: valid }, { headingPos: valid + 1 }]
    })
  )
  assert.deepEqual(pluginState(state).collapsedHeadingPositions, [valid])
})

// Folding hides the section as it is when folded. Enter on a folded heading
// opens a line below the hidden part that stays visible (also after the
// editor is rebuilt from persisted keys) until the heading is folded again.

const hiddenTexts = (state) =>
  pluginState(state)
    .decorations.find()
    .filter((decoration) => decoration.spec.hiddenByHeading !== undefined)
    .map((decoration) => state.doc.nodeAt(decoration.from).textContent)

const blockTexts = (state) => {
  const texts = []
  state.doc.forEach((node) => texts.push(node.textContent))
  return texts
}

function run(state, command) {
  let next = null
  const handled = command(state, (tr) => {
    next = state.apply(tr)
  })
  return { handled, state: next ?? state }
}

function foldAt(state, index) {
  const pos = sectionRanges.getTopLevelBlocks(state.doc)[index].from
  return state.apply(
    state.tr.setMeta(lib.HEADING_TOGGLE_PLUGIN_KEY, { type: 'toggle', headingPos: pos })
  )
}

function cursorAtEndOf(state, index) {
  const block = sectionRanges.getTopLevelBlocks(state.doc)[index]
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, block.to - 1)))
}

test('Enter at the end of a folded heading writes below the fold', () => {
  let state = foldAt(createState(['h2-a', 'p-b', 'p-c', 'h2-d', 'p-e']), 0)
  assert.deepEqual(hiddenTexts(state), ['p-b', 'p-c'])

  state = cursorAtEndOf(state, 0)
  const result = run(state, lib.insertLineBelowFold)
  assert.equal(result.handled, true)
  state = result.state
  assert.deepEqual(blockTexts(state), ['h2-a', 'p-b', 'p-c', '', 'h2-d', 'p-e'])
  const inserted = sectionRanges.getTopLevelBlocks(state.doc)[3]
  assert.equal(state.selection.from, inserted.from + 1, 'cursor in the new line')
  assert.deepEqual(hiddenTexts(state), ['p-b', 'p-c'], 'new line stays visible')

  // Typing there keeps it visible.
  state = state.apply(state.tr.insertText('typed'))
  assert.deepEqual(hiddenTexts(state), ['p-b', 'p-c'])

  // Persisted as a partial fold; a rebuilt editor shows the line again.
  const keys = lib.headingKeys.buildFoldKeys(state.doc, pluginState(state).folds)
  assert.deepEqual(keys, ['h2:h2-a:0+2'])
  let reopened = EditorState.create({ schema, doc: state.doc, plugins: [plugin()] })
  reopened = reopened.apply(
    reopened.tr.setMeta(lib.HEADING_TOGGLE_PLUGIN_KEY, {
      type: 'restore',
      folds: lib.headingKeys.resolveKeysToFolds(reopened.doc, keys)
    })
  )
  assert.deepEqual(hiddenTexts(reopened), ['p-b', 'p-c'])

  // Folding again hides the whole section, the new line included.
  state = foldAt(foldAt(state, 0), 0)
  assert.deepEqual(hiddenTexts(state), ['p-b', 'p-c', 'typed'])
  assert.deepEqual(lib.headingKeys.buildFoldKeys(state.doc, pluginState(state).folds), [
    'h2:h2-a:0'
  ])
})

test('Enter on a folded heading with an empty section and on unfolded headings', () => {
  let state = foldAt(createState(['h2-a', 'h2-b', 'p-c']), 0)
  state = cursorAtEndOf(state, 0)
  state = run(state, lib.insertLineBelowFold).state
  assert.deepEqual(blockTexts(state), ['h2-a', '', 'h2-b', 'p-c'])
  assert.deepEqual(hiddenTexts(state), [])
  assert.deepEqual(lib.headingKeys.buildFoldKeys(state.doc, pluginState(state).folds), [
    'h2:h2-a:0+0'
  ])

  // Not folded, or the cursor is not at the end: the default Enter runs.
  const unfolded = cursorAtEndOf(createState(['h2-a', 'p-b']), 0)
  assert.equal(lib.insertLineBelowFold(unfolded), false)
  const folded = foldAt(createState(['h2-a', 'p-b']), 0)
  const middle = folded.apply(folded.tr.setSelection(TextSelection.create(folded.doc, 2)))
  assert.equal(lib.insertLineBelowFold(middle), false)
})

test('Backspace below a fold never joins into hidden text', () => {
  let state = foldAt(createState(['h2-a', 'p-b', 'h2-d']), 0)
  state = run(cursorAtEndOf(state, 0), lib.insertLineBelowFold).state
  const heading = sectionRanges.getTopLevelBlocks(state.doc)[0]

  // The empty line goes away and the cursor returns to the heading.
  const result = run(state, lib.backspaceToFoldedHeading)
  assert.equal(result.handled, true)
  assert.deepEqual(blockTexts(result.state), ['h2-a', 'p-b', 'h2-d'])
  assert.equal(result.state.selection.from, heading.to - 1)

  // A non-empty block right after the hidden part keeps its text.
  const next = sectionRanges.getTopLevelBlocks(state.doc)[2]
  const withText = state.apply(state.tr.insertText('x', next.from + 1))
  const startOfText = withText.apply(
    withText.tr.setSelection(TextSelection.create(withText.doc, next.from + 1))
  )
  const kept = run(startOfText, lib.backspaceToFoldedHeading)
  assert.equal(kept.handled, true)
  assert.deepEqual(blockTexts(kept.state), ['h2-a', 'p-b', 'x', 'h2-d'])
  assert.equal(kept.state.selection.from, heading.to - 1)

  // Unfolded: the default Backspace runs.
  const plain = createState(['h2-a', 'p-b', 'p-c'])
  const third = sectionRanges.getTopLevelBlocks(plain.doc)[2]
  const atThird = plain.apply(
    plain.tr.setSelection(TextSelection.create(plain.doc, third.from + 1))
  )
  assert.equal(lib.backspaceToFoldedHeading(atThird), false)
})

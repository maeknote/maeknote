import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'
const { pickNextFocus } = await loadTs('src/renderer/features/explorer/utils/nextFocus.ts')
test('middle, last, only child and removed subtree retain a sensible focus', () => {
  assert.equal(pickNextFocus(['a', 'b', 'c'], new Set(['a', 'c']), 'b'), 'c')
  assert.equal(pickNextFocus(['a', 'b'], new Set(['a']), 'b'), 'a')
  assert.equal(pickNextFocus(['/w/p/c'], new Set(['/w/p']), '/w/p/c'), '/w/p')
  assert.equal(pickNextFocus(['a', '/w/p', '/w/p/c', 'z'], new Set(['a', 'z']), '/w/p'), 'z')
  assert.equal(pickNextFocus(['a'], new Set(), 'a'), null)
})

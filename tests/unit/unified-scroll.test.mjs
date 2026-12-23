import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'

const {
  treeViewportHeight,
  treeOffsetForScroll,
  revealRowScrollTop,
  anchoredScrollTop,
  wheelDeltaPixels
} = await loadTs('src/renderer/features/explorer/utils/unifiedScroll.ts')

test('tree window fills the space below the headers until content is measured', () => {
  assert.equal(treeViewportHeight(0, 600, 64), 536)
  assert.equal(treeViewportHeight(300, 600, 64), 300)
  assert.equal(treeViewportHeight(5000, 600, 64), 536)
  assert.equal(treeViewportHeight(300, 40, 64), 0)
})

test('tree stays at offset 0 while the shared scroller is in Favorites', () => {
  assert.equal(treeOffsetForScroll(50, 120, 1000), 0)
  assert.equal(treeOffsetForScroll(120, 120, 1000), 0)
  assert.equal(treeOffsetForScroll(400, 120, 1000), 280)
  assert.equal(treeOffsetForScroll(5000, 120, 1000), 1000)
  assert.equal(treeOffsetForScroll(400, 120, -10), 0)
})

test('reveal leaves visible rows alone and centers hidden ones', () => {
  const base = { filesTop: 100, headerStackHeight: 64, scrollerHeight: 600 }
  // Row 0 at the top of Files, scrolled to filesTop: visible.
  assert.equal(revealRowScrollTop({ ...base, rowIndex: 0, scrollTop: 100 }), null)
  // Row far below the fold: centered.
  const target = revealRowScrollTop({ ...base, rowIndex: 100, scrollTop: 0 })
  assert.equal(target, 100 + 100 * 28 - (536 - 28) / 2)
  // Row hidden under the sticky headers: centered (clamped at 0).
  assert.equal(revealRowScrollTop({ ...base, rowIndex: 1, scrollTop: 400 }), 0)
})

test('adding a favorite keeps the visible tree rows still only while browsing Files', () => {
  assert.equal(anchoredScrollTop(500, 100, 128), 528)
  assert.equal(anchoredScrollTop(500, 128, 100), 472)
  assert.equal(anchoredScrollTop(50, 100, 128), null)
  assert.equal(anchoredScrollTop(500, 100, 100), null)
  // Top of a sidebar without favorites: the first favorite must stay visible.
  assert.equal(anchoredScrollTop(0, 0, 92), null)
})

test('wheel deltas convert lines and pages to pixels', () => {
  assert.equal(wheelDeltaPixels(30, 0, 600), 30)
  assert.equal(wheelDeltaPixels(3, 1, 600), 84)
  assert.equal(wheelDeltaPixels(1, 2, 600), 600)
})

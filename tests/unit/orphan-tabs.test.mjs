// P1 Item 4: pure orphan/restore tab selectors.

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'

const { selectOrphanedTabs, selectRestoredTabs } = await loadTs(
  'src/renderer/features/editor/utils/orphanTabs.ts'
)

test('a tab whose file was deleted externally is orphaned', () => {
  const tabs = [{ id: '/w/a.md' }, { id: '/w/b.md' }]
  const out = selectOrphanedTabs(tabs, ['/w/a.md'], { '/w/a.md': false })
  assert.deepEqual(out, ['/w/a.md'])
})

test('a deleted parent folder orphans tabs under it', () => {
  const tabs = [{ id: '/w/dir/a.md' }, { id: '/w/dir/sub/b.md' }, { id: '/w/keep.md' }]
  const out = selectOrphanedTabs(tabs, ['/w/dir'], {
    '/w/dir/a.md': false,
    '/w/dir/sub/b.md': false
  })
  assert.deepEqual(out.sort(), ['/w/dir/a.md', '/w/dir/sub/b.md'])
})

test('a tab moved by the app (file still exists) is not orphaned', () => {
  const tabs = [{ id: '/w/a.md' }]
  // The delete echo fired, but existence check says it is still there.
  const out = selectOrphanedTabs(tabs, ['/w/a.md'], { '/w/a.md': true })
  assert.deepEqual(out, [])
})

test('an already-deleted tab is not re-selected', () => {
  const tabs = [{ id: '/w/a.md', conflict: 'deleted' }]
  const out = selectOrphanedTabs(tabs, ['/w/a.md'], { '/w/a.md': false })
  assert.deepEqual(out, [])
})

test('a tab not covered by any delete is ignored', () => {
  const tabs = [{ id: '/w/other.md' }]
  const out = selectOrphanedTabs(tabs, ['/w/a.md'], { '/w/other.md': false })
  assert.deepEqual(out, [])
})

test('restored tabs are the deleted ones whose file exists again', () => {
  const tabs = [
    { id: '/w/a.md', conflict: 'deleted' },
    { id: '/w/b.md', conflict: 'deleted' },
    { id: '/w/c.md' }
  ]
  const out = selectRestoredTabs(tabs, { '/w/a.md': true, '/w/b.md': false, '/w/c.md': true })
  assert.deepEqual(out, ['/w/a.md'])
})

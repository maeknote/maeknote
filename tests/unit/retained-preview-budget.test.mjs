// Eviction plan for retained preview views (stage 5 of the resize/memory plan).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadTs } from '../lib/loadTs.mjs'

const { planRetainedPreviews, RETAINED_PREVIEW_LIMITS } = await loadTs(
  'src/renderer/features/editor/components/preview/retainedPreviewBudget.ts'
)
const MiB = 1024 * 1024
const entry = (key, format, lastUsed, options = {}) => ({
  key,
  format,
  lastUsed,
  active: false,
  pinned: false,
  ...options
})

test('shared source buffers count once', () => {
  const shared = new ArrayBuffer(100 * MiB)
  const plan = planRetainedPreviews([
    entry('a:pane-main', 'pdf', 1, { report: { source: shared, renderBytes: 0 } }),
    entry('a:pane-2', 'pdf', 2, { active: true, report: { source: shared, renderBytes: 0 } })
  ])
  assert.deepEqual(plan.evict, [])
  assert.equal(plan.sourceBytes, 100 * MiB)
})

test('render bytes evict least recently used static previews first', () => {
  const plan = planRetainedPreviews([
    entry('old-pdf', 'pdf', 1, {
      report: { source: new ArrayBuffer(MiB), renderBytes: 120 * MiB }
    }),
    entry('html', 'html', 0, { report: { source: new ArrayBuffer(MiB), renderBytes: 0 } }),
    entry('newer-image', 'image', 2, {
      report: { source: new ArrayBuffer(MiB), renderBytes: 100 * MiB }
    }),
    entry('shown', 'pdf', 3, {
      active: true,
      report: { source: new ArrayBuffer(MiB), renderBytes: 60 * MiB }
    })
  ])
  assert.deepEqual(plan.evict, ['old-pdf'], 'HTML is older but not evicted for bytes')
  assert.equal(plan.overBudget, false)
})

test('count limit still evicts any format, oldest first, but never active or pinned', () => {
  const entries = Array.from({ length: 10 }, (_, index) =>
    entry(`v${index}`, index % 2 ? 'html' : 'csv', index, {
      active: index === 0,
      pinned: index === 2
    })
  )
  const plan = planRetainedPreviews(entries)
  assert.equal(entries.length - plan.evict.length, RETAINED_PREVIEW_LIMITS.maxViews)
  assert.deepEqual(plan.evict, ['v1', 'v3'])
})

test('active views over budget are kept and flagged', () => {
  const plan = planRetainedPreviews([
    entry('huge', 'pdf', 5, {
      active: true,
      report: { source: new ArrayBuffer(MiB), renderBytes: 300 * MiB }
    }),
    entry('small', 'image', 1, { report: { source: new ArrayBuffer(MiB), renderBytes: MiB } })
  ])
  assert.deepEqual(plan.evict, ['small'])
  assert.equal(plan.overBudget, true)
})

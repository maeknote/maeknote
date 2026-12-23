import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'
const { inverseSteps, validationPlan, validateActions } = await loadTs(
  'src/renderer/features/explorer/utils/fileUndoOps.ts'
)
const exists = (fingerprint = null) => ({ exists: true, occupied: true, fingerprint })
const absent = () => ({ exists: false, occupied: false, fingerprint: null })
test('inverse mapping covers each operation in reverse group order', () => {
  assert.deepEqual(
    inverseSteps([
      { kind: 'move', from: '/a', to: '/b', databaseId: 'db' },
      { kind: 'create', path: '/c', isDir: false, fingerprint: 'hash' },
      { kind: 'copy', created: '/d' },
      { kind: 'delete', path: '/e', snapshotToken: 'token' },
      { kind: 'restored', path: '/f' }
    ]),
    [
      { kind: 'trash', path: '/f' },
      { kind: 'restore', path: '/e', token: 'token' },
      { kind: 'trash', path: '/d', allowMissingSnapshot: true },
      { kind: 'trash', path: '/c', fingerprint: 'hash' },
      { kind: 'move', from: '/b', to: '/a', databaseId: 'db' }
    ]
  )
})
test('validation batches distinct paths and tokens', () => {
  assert.deepEqual(
    validationPlan([
      { kind: 'move', from: '/b', to: '/a' },
      { kind: 'restore', path: '/b', token: 'token' }
    ]),
    { paths: ['/b', '/a'], tokens: ['token'] }
  )
})
test('validation simulates chained moves without mutating the probe', () => {
  const state = { paths: { '/a': absent(), '/b': exists(), '/c': absent() }, tokens: {} }
  assert.equal(
    validateActions(
      [
        { kind: 'move', from: '/b', to: '/c' },
        { kind: 'move', from: '/c', to: '/a' }
      ],
      state
    ),
    null
  )
  assert.equal(state.paths['/b'].exists, true)
  assert.equal(
    validateActions(
      [
        { kind: 'move', from: '/b', to: '/c' },
        { kind: 'move', from: '/b', to: '/a' }
      ],
      state
    ),
    '/b'
  )
})
test('validation rejects conflicts, changed creations, absent sources and expired tokens', () => {
  const state = {
    paths: { '/a': exists('changed'), '/b': exists(), '/c': absent() },
    tokens: { good: true }
  }
  for (const [action, invalid] of [
    [{ kind: 'move', from: '/a', to: '/b' }, '/a'],
    [{ kind: 'move', from: '/c', to: '/a' }, '/c'],
    [{ kind: 'trash', path: '/a', fingerprint: 'empty' }, '/a'],
    [{ kind: 'restore', path: '/a', token: 'good' }, '/a'],
    [{ kind: 'restore', path: '/c', token: 'expired' }, '/c']
  ])
    assert.equal(validateActions([action], state), invalid)
})
test('case-only rename allows an alias but never an exact occupied destination', () => {
  const paths = { '/A': exists(), '/a': { exists: false, occupied: true, fingerprint: null } }
  assert.equal(
    validateActions([{ kind: 'move', from: '/A', to: '/a' }], { paths, tokens: {} }),
    null
  )
  paths['/a'] = exists()
  assert.equal(
    validateActions([{ kind: 'move', from: '/A', to: '/a' }], { paths, tokens: {} }),
    '/A'
  )
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { EventEmitter } from 'node:events'
import { resolve } from 'node:path'
import { loadTs } from './lib/loadTs.mjs'
const { XlsxPreviewSupervisor } = await loadTs('src/main/preview/xlsx/supervisor.ts', {
  alias: { electron: resolve('scripts/fixtures/fake-electron/index.mjs') }
})

function setup(timeout = 10000) {
  const children = []
  class Child extends EventEmitter {
    messages = []
    killed = false
    postMessage(value) {
      this.messages.push(value)
    }
    kill() {
      this.killed = true
      return true
    }
  }
  const service = new XlsxPreviewSupervisor(() => {
    const child = new Child()
    children.push(child)
    return child
  }, timeout)
  return { service, children }
}
const request = (id) => ({ requestId: id, tabSessionId: 'session', filePath: '/fixture/book.xlsx' })
const success = {
  success: true,
  sourceVersion: 'a'.repeat(64),
  sheetNames: [],
  grid: null,
  estimatedBytes: 0
}

test('only one active process; next job waits for real process exit', async () => {
  const { service, children } = setup()
  const first = service.read(1, request('first'))
  const second = service.read(2, request('second'))
  assert.equal(children.length, 1)
  children[0].emit('spawn')
  assert.equal(children[0].messages[0].requestId, 'first')
  children[0].emit('message', { requestId: 'first', result: success })
  assert.deepEqual(await first, success)
  assert.equal(children[0].killed, true)
  assert.equal(children.length, 1)
  children[0].emit('exit', 0)
  assert.equal(children.length, 2)
  service.shutdown()
  assert.equal((await second).code, 'cancelled')
  children[1].emit('exit', 0)
})

test('queue is bounded and cancellation is scoped to its window', async () => {
  const { service, children } = setup()
  const pending = [service.read(1, request('active'))]
  for (let i = 0; i < 4; i++) pending.push(service.read(2, request(`queued${i}`)))
  assert.equal((await service.read(3, request('overflow'))).code, 'busy')
  service.cancel(2, 'active')
  assert.equal(children[0].killed, false)
  service.disposeOwner(2)
  for (const result of await Promise.all(pending.slice(1))) assert.equal(result.code, 'cancelled')
  service.shutdown()
  assert.equal((await pending[0]).code, 'cancelled')
  children[0].emit('exit', 0)
})

test('cancelled job ignores a late successful result and queued work progresses', async () => {
  const { service, children } = setup()
  const first = service.read(1, request('first'))
  const next = service.read(2, request('next'))
  service.cancel(1, 'first')
  children[0].emit('message', { requestId: 'first', result: success })
  assert.equal((await first).code, 'cancelled')
  children[0].emit('exit', 0)
  children[1].emit('spawn')
  children[1].emit('message', { requestId: 'next', result: success })
  assert.equal((await next).success, true)
  children[1].emit('exit', 0)
})

test('timeout kills synchronous parsing and does not retry the source', async () => {
  const { service, children } = setup(5)
  const result = await service.read(1, request('slow'))
  assert.equal(result.code, 'timeout')
  assert.equal(children[0].killed, true)
  children[0].emit('exit', 1)
  assert.equal(children.length, 1)
  service.shutdown()
})

test('crash resolves the affected request, then starts independent queued work', async () => {
  const { service, children } = setup()
  const failed = service.read(1, request('bad'))
  const next = service.read(2, request('good'))
  children[0].emit('exit', 1)
  assert.equal((await failed).code, 'failed')
  assert.equal(children.length, 2)
  service.shutdown()
  assert.equal((await next).code, 'cancelled')
  children[1].emit('exit', 0)
})

test('invalid and duplicate requests do not allocate processes', async () => {
  const { service, children } = setup()
  assert.equal(
    (await service.read(1, { ...request('bad'), filePath: 'relative.xlsx' })).code,
    'invalid'
  )
  const pending = service.read(1, request('duplicate'))
  assert.equal((await service.read(1, request('duplicate'))).code, 'invalid')
  assert.equal(children.length, 1)
  service.shutdown()
  await pending
  children[0].emit('exit', 0)
  assert.equal((await service.read(1, request('after'))).code, 'cancelled')
})

test('cancellation before spawn still kills the eventually spawned process', async () => {
  const { service, children } = setup()
  const first = service.read(1, request('first'))
  let kills = 0
  children[0].kill = () => {
    kills++
    return kills > 1
  }
  service.cancel(1, 'first')
  assert.equal((await first).code, 'cancelled')
  children[0].emit('spawn')
  assert.equal(kills, 2)
  assert.equal(children[0].messages.length, 0)
  children[0].emit('exit', 0)
  service.shutdown()
})

test('queued jobs time out without creating a second heap when a killed process never exits', async () => {
  const { service, children } = setup(5)
  const active = service.read(1, request('never-exits'))
  const waiting = service.read(2, request('waiting'))
  children[0].emit('spawn')
  children[0].emit('message', { requestId: 'never-exits', result: success })
  assert.equal((await active).success, true)
  assert.equal(children[0].killed, true)
  assert.equal((await waiting).code, 'timeout')
  assert.equal(children.length, 1)
  children[0].emit('exit', 0)
  assert.equal(children.length, 1, 'expired queue entry must not start on a late exit')
  service.shutdown()
})

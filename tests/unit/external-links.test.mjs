import test from 'node:test'
import assert from 'node:assert/strict'
import { loadTs } from '../lib/loadTs.mjs'

const { ExternalLinks } = await loadTs('src/main/externalLinks.ts')

function fixture() {
  const state = {
    confirm: true,
    prompts: [],
    opened: [],
    choice: { open: true, dontAskAgain: false }
  }
  const dependencies = {
    shouldConfirm: () => state.confirm,
    disableConfirmation: () => {
      state.confirm = false
    },
    confirm: async (url, ownerId) => {
      state.prompts.push({ url, ownerId })
      return state.choice
    },
    open: async (url) => {
      state.opened.push(url)
    }
  }
  return { state, dependencies, links: new ExternalLinks(dependencies) }
}

test('opening waits for app confirmation and cancellation does not disable future prompts', async () => {
  const { state, links } = fixture()
  state.choice = { open: false, dontAskAgain: true }
  assert.equal(await links.open('https://example.com/?data=synthetic', 12), false)
  assert.deepEqual(state.opened, [])
  assert.equal(state.confirm, true)
  state.choice = { open: true, dontAskAgain: false }
  assert.equal(await links.open('https://example.com/', 12), true)
  assert.equal(state.prompts.length, 2)
  assert.deepEqual(state.prompts[1], { url: 'https://example.com/', ownerId: 12 })
  assert.deepEqual(state.opened, ['https://example.com/'])
})

test('do not ask again applies to future requests and can be re-enabled in settings', async () => {
  const { state, dependencies, links } = fixture()
  state.choice = { open: true, dontAskAgain: true }
  await links.open('https://example.com/first')
  assert.equal(state.confirm, false)
  const restarted = new ExternalLinks(dependencies)
  await restarted.open('mailto:hello@example.com')
  assert.equal(state.prompts.length, 1)
  state.confirm = true
  state.choice = { open: true, dontAskAgain: false }
  await restarted.open('tel:+123456')
  assert.equal(state.prompts.length, 2)
  assert.equal(state.opened.length, 3)
})

test('unsupported schemes stay blocked even when confirmation is disabled', async () => {
  const { state, links } = fixture()
  state.confirm = false
  for (const url of ['javascript:alert(1)', 'file:///tmp/example', 'custom-app://run', 'invalid']) {
    assert.equal(await links.open(url), false)
  }
  assert.deepEqual(state.prompts, [])
  assert.deepEqual(state.opened, [])
})

test('concurrent script requests cannot stack dialogs or share approval for another URL', async () => {
  const { state, dependencies } = fixture()
  let answer
  const links = new ExternalLinks({
    ...dependencies,
    confirm: () =>
      new Promise((resolve) => {
        answer = resolve
      })
  })
  const first = links.open('https://example.com/first')
  assert.deepEqual(state.opened, [])
  assert.equal(await links.open('https://example.com/second'), false)
  answer({ open: true, dontAskAgain: false })
  assert.equal(await first, true)
  assert.deepEqual(state.opened, ['https://example.com/first'])
})

test('a failed dialog resets pending state without opening a link', async () => {
  const { state, dependencies } = fixture()
  const links = new ExternalLinks({
    ...dependencies,
    confirm: async () => {
      throw new Error('closed')
    }
  })
  await assert.rejects(links.open('https://example.com/'))
  assert.deepEqual(state.opened, [])
  state.confirm = false
  assert.equal(await links.open('https://example.com/'), true)
})

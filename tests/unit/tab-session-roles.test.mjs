import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'

// Window 3 shows page 4: Electron numbers windows and pages separately.
const pages = new Map()
globalThis.tabRoleTest = pages
const dir = mkdtempSync(join(tmpdir(), 'maek-tab-roles-'))
test.after(() => rmSync(dir, { recursive: true, force: true }))
writeFileSync(
  join(dir, 'electron.js'),
  `export const webContents = { fromId: (id) => globalThis.tabRoleTest.get(id) }
export const BrowserWindow = { fromId: () => null }
`
)
writeFileSync(
  join(dir, 'entry.ts'),
  `export * from ${JSON.stringify(join(process.cwd(), 'src/main/windows/tabSessionRoles.ts'))}
export * from ${JSON.stringify(join(process.cwd(), 'src/main/windows/windowState.ts'))}
`
)
const roles = await loadTs(join(dir, 'entry.ts'), { alias: { electron: join(dir, 'electron.js') } })

function open(id, workspace) {
  const page = { sent: [], destroyed: false, isDestroyed: () => page.destroyed }
  page.send = (channel, payload) => page.sent.push({ channel, payload })
  pages.set(id, page)
  roles.windowWorkspaceContexts.set(id, workspace)
  return page
}

test('only one window per workspace saves its tabs, and closing it passes the role on', () => {
  const first = open(1, '/work')
  const second = open(4, '/work')
  open(5, '/other')

  assert.equal(roles.claimTabSessionRole(1, '/work'), 'owner')
  assert.equal(roles.claimTabSessionRole(4, '/work'), 'follower')
  assert.equal(roles.claimTabSessionRole(5, '/other'), 'owner')

  first.destroyed = true
  roles.releaseTabSessionRole(1, '/work')
  assert.equal(roles.tabSessionOwners.get('/work'), 4)
  assert.deepEqual(second.sent, [
    {
      channel: 'tabs:session:roleChanged',
      payload: { workspacePath: '/work', role: 'owner' }
    }
  ])
})

test('an owner that disappeared without releasing the role does not keep it', () => {
  const lost = open(8, '/crashed')
  assert.equal(roles.claimTabSessionRole(8, '/crashed'), 'owner')
  lost.destroyed = true
  open(9, '/crashed')
  assert.equal(roles.claimTabSessionRole(9, '/crashed'), 'owner')
})

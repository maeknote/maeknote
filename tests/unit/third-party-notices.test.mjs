import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { noticesFor, usableLicense } from '../../scripts/third-party-notices.mjs'

function project(t, packages) {
  const dir = mkdtempSync(join(tmpdir(), 'maek-notices-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const [name, { text, ...manifest }] of Object.entries(packages)) {
    const folder = join(dir, 'node_modules', name)
    mkdirSync(folder, { recursive: true })
    writeFileSync(
      join(folder, 'package.json'),
      JSON.stringify({ name, version: '1.0.0', ...manifest })
    )
    if (text) writeFileSync(join(folder, 'LICENSE'), text)
  }
  return (name) => join(dir, 'node_modules', name)
}

test('a choice of licenses resolves to one that may ship with the app', () => {
  assert.equal(usableLicense('MIT'), 'MIT')
  assert.equal(usableLicense('EPL-2.0 OR GPL-3.0-or-later'), 'GPL-3.0-or-later')
  assert.equal(usableLicense('(MPL-2.0 OR Apache-2.0)'), 'Apache-2.0')
  assert.equal(usableLicense('MIT AND SSPL-1.0'), null)
  assert.equal(usableLicense(undefined), null)
})

test('a package with an unknown license stops the build, even as a dependency', (t) => {
  const folder = project(t, {
    app: { license: 'MIT', text: 'MIT text', dependencies: { hidden: '1' } },
    hidden: { license: 'SSPL-1.0', text: 'SSPL text' }
  })
  assert.throws(() => noticesFor([folder('app')], ''), /hidden 1\.0\.0: SSPL-1\.0/)
})

test('packages with the same text share one entry, and a missing file gets the standard text', (t) => {
  const folder = project(t, {
    one: { license: 'ISC', text: 'Copyright Someone' },
    two: { license: 'ISC', text: 'Copyright Someone' },
    bare: { license: 'MIT', author: { name: 'Ada' } }
  })
  const notices = noticesFor([folder('one'), folder('two'), folder('bare')], 'Intro')
  assert.equal(notices.split('Copyright Someone').length, 2)
  assert.match(notices, /one 1\.0\.0\ntwo 1\.0\.0\nLicense: ISC/)
  assert.match(notices, /Copyright \(c\) Ada\n\nPermission is hereby granted/)
})

// About opens the app's license and a notice file that names what the app was built from.
import { runBuiltApp } from '../lib/builtApp.mjs'

await runBuiltApp('about', {
  data: { root: process.cwd() },
  async main({ electron, page, until }) {
    const assert = process.getBuiltinModule('node:assert/strict')
    const { readFileSync } = process.getBuiltinModule('node:fs')
    const opened = []
    electron.shell.openPath = async (path) => {
      opened.push(readFileSync(path, 'utf8'))
      return ''
    }
    const button = (text) =>
      `[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '${text}')`

    await until(`!!document.querySelector('[aria-label="Open settings"]')`)
    await page(`document.querySelector('[aria-label="Open settings"]').click()`)
    await until(`!!${button('About')}`)
    await page(`${button('About')}.click()`)
    await until(`!!${button('Third-party notices')}`)
    assert.ok(
      await page(`!!document.querySelector('a[href="https://github.com/maeknote/maeknote"]')`)
    )

    await page(`${button('License')}.click()`)
    await page(`${button('Third-party notices')}.click()`)
    for (const end = Date.now() + 5000; opened.length < 2 && Date.now() < end; )
      await new Promise((done) => setTimeout(done, 20))
    const [license, notices] = opened
    assert.match(license, /GNU AFFERO GENERAL PUBLIC LICENSE/)
    for (const name of ['react', '@tiptap/core', 'pdfjs-dist', 'xlsx', 'elkjs', 'electron-updater'])
      assert.match(notices, new RegExp(`^${name} \\d`, 'm'), `${name} is missing`)
    // Terms that differ from the license of the package they arrive in.
    assert.match(notices, /Reserved Font Names KaTeX_AMS/)
    assert.match(notices, /The Liberation Fonts|LIBERATION/i)
    console.log('PASS: About opens the license and the third-party notices')
  }
})

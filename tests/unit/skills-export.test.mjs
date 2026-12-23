// The copy of the bundled skills for maeknote/maek-skills.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { exportAgentSkills } from '../../scripts/export-agent-skills.mjs'

const BUNDLE = 'resources/agent-skills'

async function files(dir, base = dir) {
  const found = {}
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) Object.assign(found, await files(path, base))
    else found[relative(base, path)] = await readFile(path, 'base64')
  }
  return found
}

async function target(t) {
  const dir = await mkdtemp(join(tmpdir(), 'maek-skills-export-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('every skill is copied unchanged, and both guides name it', async (t) => {
  const dir = await target(t)
  await mkdir(join(dir, '.git'))
  const ids = await exportAgentSkills(dir)

  const source = await files(BUNDLE)
  delete source['README.md']
  assert.deepEqual(await files(join(dir, 'skills')), source)
  assert.deepEqual((await readdir(dir)).sort(), ['.git', 'LICENSE', 'README.md', 'skills'])

  const exported = await readFile(join(dir, 'README.md'), 'utf8')
  const here = await readFile(join(BUNDLE, 'README.md'), 'utf8')
  for (const id of ids) {
    assert.match(exported, new RegExp(`\\(\\./skills/${id}/\\)`))
    assert.match(here, new RegExp(`\\(\\./${id}/\\)`))
  }
})

test('a second export removes what is gone from the app', async (t) => {
  const dir = await target(t)
  await exportAgentSkills(dir)
  await mkdir(join(dir, 'skills/maek-old'))
  await writeFile(join(dir, 'skills/maek-old/SKILL.md'), 'old')
  const ids = await exportAgentSkills(dir)
  assert.deepEqual((await readdir(join(dir, 'skills'))).sort(), [...ids].sort())
})

test('a folder with other contents is left alone', async (t) => {
  const dir = await target(t)
  await mkdir(join(dir, 'skills'))
  await writeFile(join(dir, 'skills/mine.md'), 'mine')
  await assert.rejects(exportAgentSkills(dir), /does not look like the skills repository/)
  assert.equal(await readFile(join(dir, 'skills/mine.md'), 'utf8'), 'mine')
  await assert.rejects(exportAgentSkills(join(dir, 'missing')), /Clone the skills repository first/)
})

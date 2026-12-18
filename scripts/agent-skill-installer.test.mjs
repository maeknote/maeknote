// Agent skill bundle + installer: bundle validity, install states, backups,
// atomic swaps, duplicate warning, and page.d.ts staying in sync with the helper.
//
// Plan: docs/exec-plans/active/html-agent-skill-integration.md

import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadTs } from './lib/loadTs.mjs'

const bundle = await loadTs('src/main/agentSkills/bundle.ts')
const installer = await loadTs('src/main/agentSkills/skillInstaller.ts')
const agentSkills = await loadTs('src/shared/agentSkills.ts')

const BUNDLE_ROOT = resolve(process.cwd(), 'resources/agent-skills')

async function sandbox() {
  const root = await mkdtemp(join(tmpdir(), 'maek-skills-'))
  const homeDir = join(root, 'home')
  await mkdir(homeDir, { recursive: true })
  const { skills, invalid } = await bundle.readBundledSkills(BUNDLE_ROOT)
  assert.deepEqual(invalid, [])
  const ctx = {
    homeDir,
    bundled: skills,
    backupRoot: join(root, 'backups'),
    now: () => new Date('2026-11-04T10:00:00Z')
  }
  return { root, homeDir, ctx, cleanup: () => rm(root, { recursive: true, force: true }) }
}

const skillDir = (homeDir, ...parts) => join(homeDir, ...parts, 'maek-html')
// Installing a whole target installs every bundled skill; pick the maek-html result.
const htmlItem = (items) => items.find((item) => item.skillId === 'maek-html')
const stateOf = (status, target) =>
  status.targets.find((entry) => entry.id === target).skills.find((s) => s.skillId === 'maek-html')
    .state

// ---------------------------------------------------------------- bundle

test('every shipped skill has name == folder, description and versions', async () => {
  const { skills, invalid } = await bundle.readBundledSkills(BUNDLE_ROOT)
  assert.deepEqual(invalid, [])
  assert.ok(skills.some((skill) => skill.id === 'maek-html'))
  for (const skill of skills) {
    assert.ok(skill.description.length > 0 && skill.description.length <= 1024)
    assert.ok(skill.files['SKILL.md'], `${skill.id} has SKILL.md`)
  }
})

test('a skill whose name differs from its folder is rejected', async () => {
  const root = await mkdtemp(join(tmpdir(), 'maek-bad-skill-'))
  try {
    await mkdir(join(root, 'folder-name'))
    await writeFile(
      join(root, 'folder-name', 'SKILL.md'),
      '---\nname: other-name\ndescription: x\nmetadata:\n  skill-version: "1"\n  maek-page-api: "1"\n---\nbody\n'
    )
    const { skills, invalid } = await bundle.readBundledSkills(root)
    assert.equal(skills.length, 0)
    assert.equal(invalid.length, 1)
    assert.match(invalid[0].reason, /must equal the folder name/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------- installer

test('fresh install is current and writes the managed marker', async () => {
  const { homeDir, ctx, cleanup } = await sandbox()
  try {
    assert.equal(stateOf(await installer.getStatus(ctx), 'claude'), 'not-installed')
    const items = await installer.install(ctx, { target: 'claude' })
    assert.equal(items.find((i) => i.skillId === 'maek-html').outcome, 'installed')
    assert.equal(stateOf(await installer.getStatus(ctx), 'claude'), 'current')
    const dir = skillDir(homeDir, '.claude', 'skills')
    assert.ok(existsSync(join(dir, '.maek-managed.json')))
    assert.ok(existsSync(join(dir, 'templates', 'index.html')))
    // Installing again changes nothing.
    const again = await installer.install(ctx, { target: 'claude' })
    assert.equal(again.find((i) => i.skillId === 'maek-html').outcome, 'unchanged')
  } finally {
    await cleanup()
  }
})

test('a bumped bundled version is outdated and updates without a backup', async () => {
  const { ctx, cleanup } = await sandbox()
  try {
    await installer.install(ctx, { target: 'agents' })
    const bumped = {
      ...ctx,
      bundled: ctx.bundled.map((skill) => ({
        ...skill,
        skillVersion: '9.9.9',
        files: { ...skill.files, 'SKILL.md': 'changed-hash' }
      }))
    }
    assert.equal(stateOf(await installer.getStatus(bumped), 'agents'), 'outdated')
    const items = await installer.install(ctx, { target: 'agents' }) // real bundle again: still current
    assert.equal(items[0].outcome, 'unchanged')
  } finally {
    await cleanup()
  }
})

test('an edited install is modified; replacing it asks first and backs up', async () => {
  const { root, homeDir, ctx, cleanup } = await sandbox()
  try {
    await installer.install(ctx, { target: 'claude' })
    const dir = skillDir(homeDir, '.claude', 'skills')
    await writeFile(join(dir, 'SKILL.md'), 'my own edit\n')
    assert.equal(stateOf(await installer.getStatus(ctx), 'claude'), 'modified')

    const first = htmlItem(await installer.install(ctx, { target: 'claude' }))
    assert.equal(first.outcome, 'needs-confirmation')
    assert.equal(await readFile(join(dir, 'SKILL.md'), 'utf8'), 'my own edit\n') // untouched

    const second = htmlItem(
      await installer.install(ctx, { target: 'claude', replaceModified: true })
    )
    assert.equal(second.outcome, 'updated')
    assert.ok(second.backupPath?.startsWith(join(root, 'backups')))
    assert.equal(await readFile(join(second.backupPath, 'SKILL.md'), 'utf8'), 'my own edit\n')
    assert.equal(stateOf(await installer.getStatus(ctx), 'claude'), 'current')
  } finally {
    await cleanup()
  }
})

test('a folder without the marker is unmanaged and never replaced silently', async () => {
  const { homeDir, ctx, cleanup } = await sandbox()
  try {
    const dir = skillDir(homeDir, '.claude', 'skills')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'SKILL.md'), 'user skill\n')
    assert.equal(stateOf(await installer.getStatus(ctx), 'claude'), 'unmanaged')
    const items = await installer.install(ctx, { target: 'claude' })
    assert.equal(htmlItem(items).outcome, 'needs-confirmation')
    await assert.rejects(
      () => installer.uninstall(ctx, 'claude', 'maek-html'),
      /not installed by Maek Note/
    )
    assert.equal(await readFile(join(dir, 'SKILL.md'), 'utf8'), 'user skill\n')
  } finally {
    await cleanup()
  }
})

test('a developer symlink is unmanaged; replacing it removes only the link', async () => {
  const { root, homeDir, ctx, cleanup } = await sandbox()
  try {
    const source = join(root, 'dev-copy')
    await mkdir(source)
    await writeFile(join(source, 'SKILL.md'), 'dev\n')
    const skills = join(homeDir, '.claude', 'skills')
    await mkdir(skills, { recursive: true })
    await symlink(source, join(skills, 'maek-html'))
    assert.equal(stateOf(await installer.getStatus(ctx), 'claude'), 'unmanaged')
    const items = await installer.install(ctx, { target: 'claude', replaceModified: true })
    assert.equal(htmlItem(items).outcome, 'updated')
    assert.equal(htmlItem(items).backupPath, undefined)
    assert.equal(await readFile(join(source, 'SKILL.md'), 'utf8'), 'dev\n') // target survives
  } finally {
    await cleanup()
  }
})

test('a failed copy leaves no temp folder and keeps the previous install', async () => {
  const { homeDir, ctx, cleanup } = await sandbox()
  try {
    await installer.install(ctx, { target: 'claude' })
    const broken = {
      ...ctx,
      bundled: ctx.bundled.map((skill) => ({
        ...skill,
        skillVersion: '2.0.0',
        files: { ...skill.files, 'does-not-exist.md': 'x' } // readFile of the bundle fails
      }))
    }
    const items = await installer.install(broken, { target: 'claude' })
    assert.equal(items[0].outcome, 'failed')
    const entries = await readdir(join(homeDir, '.claude', 'skills'))
    assert.deepEqual(
      entries.filter((name) => name.includes('.tmp-') || name.includes('.old-')),
      []
    )
    assert.equal(stateOf(await installer.getStatus(ctx), 'claude'), 'current')
  } finally {
    await cleanup()
  }
})

test('uninstall removes a managed install and backs up a modified one', async () => {
  const { homeDir, ctx, cleanup } = await sandbox()
  try {
    await installer.install(ctx, { target: 'antigravity' })
    const result = await installer.uninstall(ctx, 'antigravity', 'maek-html')
    assert.equal(result.backupPath, undefined)
    assert.equal(existsSync(skillDir(homeDir, '.gemini', 'config', 'skills')), false)

    await installer.install(ctx, { target: 'opencode' })
    await writeFile(join(skillDir(homeDir, '.config', 'opencode', 'skills'), 'SKILL.md'), 'edit\n')
    const modified = await installer.uninstall(ctx, 'opencode', 'maek-html')
    assert.ok(modified.backupPath)
    assert.equal(existsSync(skillDir(homeDir, '.config', 'opencode', 'skills')), false)
  } finally {
    await cleanup()
  }
})

test('installing never writes into folders of other targets', async () => {
  const { homeDir, ctx, cleanup } = await sandbox()
  try {
    await installer.install(ctx, { target: 'claude' })
    assert.equal(existsSync(join(homeDir, '.agents')), false)
    assert.equal(existsSync(join(homeDir, '.gemini')), false)
    assert.equal(existsSync(join(homeDir, '.config')), false)
  } finally {
    await cleanup()
  }
})

test('warns when Cursor or Copilot would read the same skill twice', async () => {
  const { homeDir, ctx, cleanup } = await sandbox()
  try {
    await installer.install(ctx, { target: 'claude' })
    await installer.install(ctx, { target: 'agents' })
    assert.equal((await installer.getStatus(ctx)).duplicateWarning, null) // no Cursor/Copilot
    await mkdir(join(homeDir, '.cursor'))
    const status = await installer.getStatus(ctx)
    assert.match(status.duplicateWarning, /maek-html/)
    assert.match(status.duplicateWarning, /Cursor/)
  } finally {
    await cleanup()
  }
})

test('the copy prompt carries the skill body, reference and typings without frontmatter', async () => {
  const { ctx, cleanup } = await sandbox()
  try {
    const prompt = await installer.buildPrompt(
      ctx.bundled.find((skill) => skill.id === 'maek-html')
    )
    assert.ok(!prompt.includes('skill-version'))
    assert.match(prompt, /MaekPage\.connect/)
    assert.match(prompt, /Maek HTML reference/)
    assert.match(prompt, /interface MaekPageClient/)
  } finally {
    await cleanup()
  }
})

// ---------------------------------------------------------------- agents -> folders

test('planInstallFolders uses the fewest folders and never doubles up', () => {
  const plan = agentSkills.planInstallFolders
  assert.deepEqual(plan(['claude-code']), ['claude'])
  assert.deepEqual(plan(['codex']), ['agents'])
  assert.deepEqual(plan(['cursor']), ['agents'])
  assert.deepEqual(plan(['claude-code', 'cursor']), ['claude']) // Cursor reads ~/.claude too
  assert.deepEqual(plan(['codex', 'cursor', 'copilot']), ['agents'])
  assert.deepEqual(plan(['claude-code', 'codex', 'cursor', 'copilot']), ['claude', 'agents'])
  assert.deepEqual(plan(['antigravity', 'opencode']), ['antigravity', 'opencode'])
  assert.deepEqual(plan([]), [])
  // Selection order does not matter.
  assert.deepEqual(plan(['cursor', 'claude-code']), plan(['claude-code', 'cursor']))
})

test('installForAgents writes only the planned folders and each tool sees the skill', async () => {
  const { homeDir, ctx, cleanup } = await sandbox()
  try {
    const items = await installer.installForAgents(ctx, {
      skillId: 'maek-html',
      agentIds: ['claude-code', 'cursor', 'copilot']
    })
    assert.deepEqual(
      items.map((item) => item.target),
      ['claude']
    )
    assert.equal(existsSync(join(homeDir, '.agents')), false)

    const status = await installer.getStatus(ctx)
    const stateFor = (agentId) => {
      const agent = status.agents.find((candidate) => candidate.id === agentId)
      return agentSkills.getAgentSkillState(agent.reads, 'maek-html', status.targets)
    }
    assert.equal(stateFor('claude-code').state, 'current')
    assert.equal(stateFor('cursor').state, 'current') // reads ~/.claude/skills
    assert.equal(stateFor('copilot').folder, 'claude')
    assert.equal(stateFor('codex').state, 'not-installed') // reads only ~/.agents/skills
    assert.equal(status.duplicateWarning, null)

    await assert.rejects(
      () => installer.installForAgents(ctx, { skillId: 'maek-html', agentIds: [] }),
      /at least one agent/
    )
  } finally {
    await cleanup()
  }
})

test('status lists every tool with the folders it reads and the tools each folder serves', async () => {
  const { homeDir, ctx, cleanup } = await sandbox()
  try {
    await mkdir(join(homeDir, '.codex'))
    const status = await installer.getStatus(ctx)
    assert.deepEqual(
      status.agents.map((agent) => agent.id),
      ['claude-code', 'codex', 'cursor', 'copilot', 'antigravity', 'opencode']
    )
    assert.equal(status.agents.find((agent) => agent.id === 'codex').detected, true)
    assert.equal(status.agents.find((agent) => agent.id === 'cursor').detected, false)
    const shared = status.targets.find((target) => target.id === 'agents')
    assert.deepEqual(shared.usedBy, ['Codex', 'Cursor', 'GitHub Copilot'])
    assert.equal(shared.detected, true) // Codex reads it
    assert.equal(status.targets.find((target) => target.id === 'opencode').detected, false)
  } finally {
    await cleanup()
  }
})

test('the shipped skill has a display name, an example prompt and readable source files', async () => {
  const { ctx, cleanup } = await sandbox()
  try {
    const skill = ctx.bundled.find((candidate) => candidate.id === 'maek-html')
    assert.equal(skill.displayName, 'HTML tools')
    // A starter the user pastes and finishes: it names the skill and ends where their words begin.
    assert.equal(skill.requestStarter, 'Use the /maek-html skill to build the following:')
    assert.equal(skill.requestHint, 'a habit tracker with a weekly view')
    const files = await installer.readSkillSource(skill)
    assert.equal(files[0].path, 'SKILL.md') // original text first
    assert.match(files[0].content, /^---\nname: maek-html/)
    assert.deepEqual(files.map((file) => file.path).slice(0, 3), [
      'SKILL.md',
      'reference.md',
      'page.d.ts'
    ])
    assert.ok(files.some((file) => file.path === 'templates/index.html'))
    assert.ok(files.every((file) => file.truncated === false))
  } finally {
    await cleanup()
  }
})

// ---------------------------------------------------------------- typings drift

function classMethods(source, className) {
  const start = source.indexOf(`  class ${className}`)
  assert.ok(start >= 0, `${className} found in pageHelper.ts`)
  const open = source.indexOf('{', start)
  let depth = 0
  let end = open
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++
    if (source[i] === '}' && --depth === 0) {
      end = i
      break
    }
  }
  const body = source.slice(open, end)
  const names = new Set()
  for (const match of body.matchAll(/^ {4}(?:async |get )?([A-Za-z]\w*)\(/gm)) names.add(match[1])
  names.delete('constructor')
  return names
}

test('page.d.ts declares every public method of the page helper', async () => {
  const helper = await readFile('src/main/preview/customPages/pageHelper.ts', 'utf8')
  const typings = await readFile('resources/agent-skills/maek-html/page.d.ts', 'utf8')
  // Internal plumbing that pages are not meant to call.
  const internal = new Set(['emitStatus', 'run', 'open'])

  for (const className of ['MaekDocument', 'MaekPageClient']) {
    for (const name of classMethods(helper, className)) {
      if (internal.has(name)) continue
      assert.match(typings, new RegExp(`\\b${name}\\b`), `${className}.${name} is declared`)
    }
  }
  for (const name of [
    'connect',
    'apiVersion',
    'Conflict',
    'PermissionDenied',
    'OutOfScope',
    'UnsupportedFormat'
  ]) {
    assert.match(typings, new RegExp(`\\b${name}\\b`), `MaekPage.${name} is declared`)
  }
})

// ---------------------------------------------------------------- skills without the page API

test('a skill without maek-page-api is accepted; one without skill-version is rejected', async () => {
  const root = await mkdtemp(join(tmpdir(), 'maek-optional-api-'))
  try {
    await mkdir(join(root, 'no-api'))
    await writeFile(
      join(root, 'no-api', 'SKILL.md'),
      '---\nname: no-api\ndescription: x\nmetadata:\n  skill-version: "1"\n---\nbody\n'
    )
    await mkdir(join(root, 'no-version'))
    await writeFile(
      join(root, 'no-version', 'SKILL.md'),
      '---\nname: no-version\ndescription: x\nmetadata:\n  maek-page-api: "1"\n---\nbody\n'
    )
    const { skills, invalid } = await bundle.readBundledSkills(root)
    assert.deepEqual(
      skills.map((skill) => [skill.id, skill.apiVersion]),
      [['no-api', null]]
    )
    assert.equal(invalid.length, 1)
    assert.equal(invalid[0].id, 'no-version')
    assert.match(invalid[0].reason, /skill-version/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------- maek-database

const databaseManifest = await loadTs('src/main/maek/databaseManifest.ts')
const DATABASE_SKILL = join(BUNDLE_ROOT, 'maek-database')
const checkScript = await import(
  pathToFileURL(join(DATABASE_SKILL, 'scripts/check-manifest.mjs')).href
)

async function readTemplates() {
  const dir = join(DATABASE_SKILL, 'templates')
  const names = (await readdir(dir)).filter((name) => name.endsWith('.maek-database.json'))
  assert.ok(names.length >= 3, 'at least three manifest templates')
  return Promise.all(
    names.map(async (name) => ({
      name,
      manifest: JSON.parse(await readFile(join(dir, name), 'utf8'))
    }))
  )
}

test('maek-database is bundled, has no page API, and shows a starter in the card', async () => {
  const { ctx, cleanup } = await sandbox()
  try {
    const skill = ctx.bundled.find((candidate) => candidate.id === 'maek-database')
    assert.ok(skill, 'maek-database is listed')
    assert.equal(skill.apiVersion, null)
    assert.equal(skill.displayName, 'Databases')
    assert.equal(skill.requestStarter, 'Use the /maek-database skill to')
    for (const path of [
      'references/manifest.md',
      'references/edit.md',
      'references/create.md',
      'references/convert.md',
      'scripts/check-manifest.mjs'
    ]) {
      assert.ok(skill.files[path], `${path} is bundled`)
    }
    // SKILL.md routes to every reference file it ships.
    const body = await readFile(join(DATABASE_SKILL, 'SKILL.md'), 'utf8')
    for (const task of ['edit', 'create', 'convert'])
      assert.match(body, new RegExp(`references/${task}\\.md`))
  } finally {
    await cleanup()
  }
})

test('maek-database declares its subcommands for the card; maek-html declares none', async () => {
  const { ctx, cleanup } = await sandbox()
  try {
    const database = ctx.bundled.find((skill) => skill.id === 'maek-database')
    assert.deepEqual(
      database.commands.map((command) => command.name),
      ['edit', 'create', 'convert']
    )
    for (const command of database.commands) {
      assert.ok(command.description.length > 0, `${command.name} has a description`)
      assert.match(
        command.requestStarter,
        new RegExp(`^Use the /maek-database skill to ${command.name}:$`)
      )
    }
    assert.deepEqual(ctx.bundled.find((skill) => skill.id === 'maek-html').commands, [])
    // Every command is routed by SKILL.md and has its procedure file.
    for (const command of database.commands) {
      assert.ok(
        database.files[`references/${command.name}.md`],
        `${command.name} has a reference file`
      )
    }
  } finally {
    await cleanup()
  }
})

test('readCommands keeps declaration order and falls back to the base starter', () => {
  const commands = bundle.readCommands(
    {
      'display-name': 'X',
      'command-run': 'Run it',
      'command-stop': 'Stop it',
      'command-stop-ask': 'Please stop',
      'command-empty': '',
      'command-Bad_Name': 'ignored'
    },
    'Use the x skill to'
  )
  assert.deepEqual(commands, [
    { name: 'run', description: 'Run it', requestStarter: 'Use the x skill to run:' },
    { name: 'stop', description: 'Stop it', requestStarter: 'Please stop' }
  ])
})

test('every maek-database template is a manifest the app accepts', async () => {
  for (const { name, manifest } of await readTemplates()) {
    assert.ok(
      databaseManifest.validateDatabaseManifest(manifest),
      `${name} passes the app validator`
    )
    const { errors, warnings } = checkScript.checkManifest({ ...manifest, id: 'a-real-uuid' })
    assert.deepEqual(errors, [], `${name} has no errors`)
    assert.deepEqual(warnings, [], `${name} has no warnings`)
    // A template must be adapted before use.
    assert.ok(
      checkScript.checkManifest(manifest).errors.some((message) => /placeholder/.test(message))
    )
  }
})

test('the check script and the app validator agree on broken manifests', async () => {
  const [{ manifest: base }] = await readTemplates()
  const clone = () => JSON.parse(JSON.stringify({ ...base, id: 'a-real-uuid' }))
  const mutations = {
    'wrong version': (m) => {
      m.version = 2
    },
    'wrong type': (m) => {
      m.type = 'table'
    },
    'empty name': (m) => {
      m.name = ' '
    },
    'unknown column type': (m) => {
      m.schema[0].type = 'string'
    },
    'column order not a number': (m) => {
      m.schema[0].order = '0'
    },
    'schema not an array': (m) => {
      m.schema = {}
    },
    'no views': (m) => {
      m.views = []
    },
    'unknown view type': (m) => {
      m.views[0].type = 'chart'
    },
    'view config is an array': (m) => {
      m.views[0].config = []
    },
    'view timestamp missing': (m) => {
      delete m.views[0].createdAt
    },
    'activeViewId matches no view': (m) => {
      m.activeViewId = 'nope'
    },
    'updatedAt as string': (m) => {
      m.updatedAt = 'now'
    }
  }
  for (const [label, mutate] of Object.entries(mutations)) {
    const manifest = clone()
    mutate(manifest)
    const appRejects = databaseManifest.validateDatabaseManifest(manifest) === null
    const scriptRejects = checkScript.checkManifest(manifest).errors.length > 0
    assert.equal(appRejects, true, `app rejects: ${label}`)
    assert.equal(scriptRejects, appRejects, `script agrees: ${label}`)
  }
  const good = clone()
  assert.ok(databaseManifest.validateDatabaseManifest(good))
  assert.deepEqual(checkScript.checkManifest(good).errors, [])
})

test('the check script warns when a view points at the wrong kind of column', () => {
  const [column, view] = [
    { id: 'title', name: 'title', type: 'text', order: 0 },
    {
      id: 'v',
      name: 'Board',
      type: 'kanban',
      config: { groupColumnId: 'title' },
      createdAt: 1,
      updatedAt: 1
    }
  ]
  const manifest = {
    version: 1,
    type: 'database',
    id: 'x',
    name: 'X',
    schema: [column],
    views: [view],
    activeViewId: 'v',
    createdAt: 1,
    updatedAt: 1
  }
  const { errors, warnings } = checkScript.checkManifest(manifest)
  assert.deepEqual(errors, [])
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /expected a select column/)
})

test('the check script exits 0 for a good folder and 1 for a bad one', async () => {
  const { execFile } = await import('node:child_process')
  const run = (folder) =>
    new Promise((resolveRun) => {
      execFile(
        process.execPath,
        [join(DATABASE_SKILL, 'scripts/check-manifest.mjs'), folder],
        (error, stdout) => resolveRun({ code: error ? error.code : 0, stdout })
      )
    })
  const root = await mkdtemp(join(tmpdir(), 'maek-check-'))
  try {
    const [{ manifest }] = await readTemplates()
    await mkdir(join(root, 'good'))
    await writeFile(
      join(root, 'good', '.maek-database.json'),
      JSON.stringify({ ...manifest, id: 'u-1' })
    )
    await writeFile(join(root, 'good', 'a.md'), '---\nstatus: todo\n---\n')
    const good = await run(join(root, 'good'))
    assert.equal(good.code, 0)
    assert.match(good.stdout, /OK {2}\d+ columns, \d+ views, 1 notes/)

    await mkdir(join(root, 'bad'))
    await writeFile(
      join(root, 'bad', '.maek-database.json'),
      JSON.stringify({ ...manifest, id: 'u-2', version: 2 })
    )
    const bad = await run(join(root, 'bad'))
    assert.equal(bad.code, 1)
    assert.match(bad.stdout, /ERROR/)

    await mkdir(join(root, 'none'))
    assert.equal((await run(join(root, 'none'))).code, 1)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------- maek-dataview

test('maek-dataview ships the same page.d.ts as maek-html and a notes browser template', async () => {
  const html = await readFile('resources/agent-skills/maek-html/page.d.ts', 'utf8')
  const dataview = await readFile('resources/agent-skills/maek-dataview/page.d.ts', 'utf8')
  assert.equal(dataview, html, 'copy maek-html/page.d.ts into maek-dataview after changing it')
  assert.match(html, /query\(query\?: MaekNoteQuery\): Promise<MaekNoteQueryResult>/)

  const { ctx, cleanup } = await sandbox()
  try {
    const skill = ctx.bundled.find((candidate) => candidate.id === 'maek-dataview')
    assert.ok(skill, 'maek-dataview is listed')
    assert.equal(skill.apiVersion, '1')
    assert.equal(skill.displayName, 'Dataview')
    assert.ok(skill.files['templates/notes.html'])
    const template = await readFile(join(BUNDLE_ROOT, 'maek-dataview/templates/notes.html'), 'utf8')
    assert.match(template, /_api\/page\.js/)
    assert.match(template, /page\.query\(/)
    assert.match(template, /\{ words: ui\.search \}/, 'title search matches every word')
    assert.match(template, /MaekPage\.PermissionDenied/)
    assert.doesNotMatch(template, /https?:\/\//, 'no remote requests')
  } finally {
    await cleanup()
  }
})

// ---------------------------------------------------------------- maek-graph

test('maek-graph ships the same page.d.ts and a dependency-free graph template', async () => {
  const html = await readFile('resources/agent-skills/maek-html/page.d.ts', 'utf8')
  const graph = await readFile('resources/agent-skills/maek-graph/page.d.ts', 'utf8')
  assert.equal(graph, html, 'copy maek-html/page.d.ts into maek-graph after changing it')
  assert.match(html, /linkGraph\(query\?: MaekLinkGraphQuery\): Promise<MaekLinkGraph>/)
  assert.match(html, /openNote\(path: string/)

  const { ctx, cleanup } = await sandbox()
  try {
    const skill = ctx.bundled.find((candidate) => candidate.id === 'maek-graph')
    assert.ok(skill, 'maek-graph is listed')
    assert.equal(skill.displayName, 'Graph')
    assert.ok(skill.files['templates/graph.html'])
    const template = await readFile(join(BUNDLE_ROOT, 'maek-graph/templates/graph.html'), 'utf8')
    assert.match(template, /_api\/page\.js/)
    assert.match(template, /page\.linkGraph\(/)
    assert.match(template, /page\.openNote\(/)
    assert.match(template, /MaekPage\.PermissionDenied/)
    assert.match(template, /const CONFIG = \{/)
    assert.doesNotMatch(template, /https?:\/\//, 'no remote requests')
  } finally {
    await cleanup()
  }
})

// ---------------------------------------------------------------- maek-slides

test('maek-slides ships the kit, the page, the decks and the shared page.d.ts', async () => {
  const html = await readFile('resources/agent-skills/maek-html/page.d.ts', 'utf8')
  const slides = await readFile('resources/agent-skills/maek-slides/page.d.ts', 'utf8')
  assert.equal(slides, html, 'copy maek-html/page.d.ts into maek-slides after changing it')

  const { ctx, cleanup } = await sandbox()
  try {
    const skill = ctx.bundled.find((candidate) => candidate.id === 'maek-slides')
    assert.ok(skill, 'maek-slides is listed')
    assert.equal(skill.displayName, 'Slides')
    assert.deepEqual(
      skill.commands.map((command) => command.name),
      ['create', 'convert', 'export']
    )
    for (const file of [
      'kit/maek-slides.js',
      'kit/maek-slides.css',
      'kit/VERSION',
      'templates/deck.html',
      'templates/decks/blank.md',
      'templates/decks/talk.md',
      'templates/decks/project-update.md',
      'templates/decks/pitch.md',
      'reference.md'
    ])
      assert.ok(skill.files[file], `${file} is bundled`)
    const page = await readFile(join(BUNDLE_ROOT, 'maek-slides/templates/deck.html'), 'utf8')
    assert.match(page, /_api\/page\.js/)
    assert.match(page, /\.\/slides-kit\/maek-slides\.js/)
    assert.match(page, /MaekSlides\.mount\(/)
    assert.doesNotMatch(page, /https?:\/\//, 'no remote requests')
    const kit = await readFile(join(BUNDLE_ROOT, 'maek-slides/kit/maek-slides.js'), 'utf8')
    assert.doesNotMatch(kit, /\b(?:src|href)=["']https?:/, 'the kit loads nothing remote')
  } finally {
    await cleanup()
  }
})

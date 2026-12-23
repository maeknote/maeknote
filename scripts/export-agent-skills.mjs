// Writes the bundled skills into a clone of maeknote/maek-skills:
//
//   npm run skills:export -- ../maek-skills
//
// The app repository stays the source. The target gets skills/<id>/, README.md and LICENSE; a skill
// that no longer exists here is removed there. Nothing is committed or pushed.

import { cp, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const bundle = join(root, 'resources/agent-skills')
const readme = join(root, 'scripts/skills-repo/README.md')

const exists = (path) =>
  stat(path).then(
    () => true,
    () => false
  )

/** A folder is safe to write into when it is new, or when an earlier export made it. */
async function assertOwnTarget(target) {
  const entries = (await readdir(target)).filter((name) => name !== '.git')
  if (!entries.length) return
  const title = (await readFile(readme, 'utf8')).split('\n')[0]
  const current = await readFile(join(target, 'README.md'), 'utf8').catch(() => '')
  if (current.split('\n')[0] !== title)
    throw new Error(`${target} is not empty and does not look like the skills repository`)
}

export async function exportAgentSkills(target) {
  if (!(await exists(target))) throw new Error(`Clone the skills repository first: ${target}`)
  await assertOwnTarget(target)

  const ids = []
  for (const entry of await readdir(bundle, { withFileTypes: true })) {
    if (entry.isDirectory() && (await exists(join(bundle, entry.name, 'SKILL.md'))))
      ids.push(entry.name)
  }

  await rm(join(target, 'skills'), { recursive: true, force: true })
  await mkdir(join(target, 'skills'))
  for (const id of ids) await cp(join(bundle, id), join(target, 'skills', id), { recursive: true })
  await cp(readme, join(target, 'README.md'))
  await cp(join(bundle, 'maek-html/LICENSE'), join(target, 'LICENSE'))
  return ids
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2]
  if (!folder) {
    console.error('Usage: npm run skills:export -- <clone of maeknote/maek-skills>')
    process.exit(2)
  }
  const target = resolve(process.env.INIT_CWD ?? process.cwd(), folder)
  try {
    const ids = await exportAgentSkills(target)
    console.log(`Wrote ${ids.length} skills to ${target}: ${ids.join(', ')}`)
    console.log('Look at the changes there, then commit and push them.')
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}

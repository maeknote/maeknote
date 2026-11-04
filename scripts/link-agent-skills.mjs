// Development helper: symlink the bundled skills into ~/.claude/skills and
// ~/.agents/skills so edits to resources/agent-skills/ show up in a running agent.
// The installer treats a symlink as "unmanaged" and replaces it only on request.

import { mkdir, readdir, rm, symlink, lstat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const bundle = resolve(process.cwd(), 'resources/agent-skills')
const targets = [join(homedir(), '.claude', 'skills'), join(homedir(), '.agents', 'skills')]

for (const entry of await readdir(bundle, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue
  for (const dir of targets) {
    const link = join(dir, entry.name)
    await mkdir(dir, { recursive: true })
    const existing = await lstat(link).catch(() => null)
    if (existing && !existing.isSymbolicLink()) {
      console.warn(`skip ${link}: a real folder exists. Remove or uninstall it first.`)
      continue
    }
    if (existing) await rm(link)
    await symlink(join(bundle, entry.name), link)
    console.log(`linked ${link}`)
  }
}

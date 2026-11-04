import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Marker file written into every installed skill folder. */
export const MANAGED_MARKER = '.maek-managed.json'

export interface BundledSkill {
  /** Folder name, equal to the frontmatter `name`. */
  id: string
  /** Friendly title for the UI; falls back to the id. */
  displayName: string
  description: string
  /**
   * The start of a request the user pastes into an agent and finishes with their own words.
   * It must read naturally with anything after it, for example "Use the maek-html skill to
   * build the following:".
   */
  requestStarter: string
  /** An example of how to finish it, for example "a habit tracker with a weekly view". */
  requestHint: string | null
  skillVersion: string
  apiVersion: string
  /** Absolute path of the bundled skill folder (may live inside app.asar). */
  dir: string
  /** Relative path (forward slashes) → sha256 of every bundled file. */
  files: Record<string, string>
}

export interface InvalidBundledSkill {
  id: string
  reason: string
}

export interface SkillFrontmatter {
  name: string | null
  description: string
  metadata: Record<string, string>
}

function unquote(value: string): string {
  const trimmed = value.trim()
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

/** Splits `SKILL.md` into its frontmatter block and body. */
export function splitSkillFile(content: string): { frontmatter: string | null; body: string } {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!match) return { frontmatter: null, body: content }
  return { frontmatter: match[1], body: content.slice(match[0].length) }
}

/** Reads `name`, `description` and a one-level `metadata:` map. */
export function parseSkillFrontmatter(content: string): SkillFrontmatter {
  const { frontmatter } = splitSkillFile(content)
  const result: SkillFrontmatter = { name: null, description: '', metadata: {} }
  if (!frontmatter) return result

  let inMetadata = false
  for (const line of frontmatter.split(/\r?\n/)) {
    if (!line.trim()) continue
    const indented = /^\s+/.test(line)
    const match = line.trim().match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (!match) continue
    const [, key, value] = match
    if (indented) {
      if (inMetadata) result.metadata[key] = unquote(value)
      continue
    }
    inMetadata = key === 'metadata' && value === ''
    if (key === 'name') result.name = unquote(value) || null
    if (key === 'description') result.description = unquote(value)
  }
  return result
}

export function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/** Hashes every file below `dir` except the managed marker. */
export async function hashDirectory(dir: string, base = dir): Promise<Record<string, string>> {
  const files: Record<string, string> = {}
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const absolute = join(dir, entry.name)
    if (entry.isDirectory()) {
      Object.assign(files, await hashDirectory(absolute, base))
      continue
    }
    const relative = absolute
      .slice(base.length + 1)
      .split('\\')
      .join('/')
    if (relative === MANAGED_MARKER) continue
    // Anything that is not a plain file never matches a bundled hash.
    files[relative] = entry.isFile() ? sha256(await readFile(absolute)) : 'unsupported-entry'
  }
  return files
}

/**
 * Reads every `<root>/<id>/SKILL.md` bundled with the app. A skill whose
 * frontmatter `name` differs from its folder name is reported as invalid:
 * Cursor and Copilot silently skip such a skill and OpenCode requires `name`.
 */
export async function readBundledSkills(
  root: string
): Promise<{ skills: BundledSkill[]; invalid: InvalidBundledSkill[] }> {
  const skills: BundledSkill[] = []
  const invalid: InvalidBundledSkill[] = []

  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const dir = join(root, entry.name)
    let content: string
    try {
      content = await readFile(join(dir, 'SKILL.md'), 'utf8')
    } catch {
      continue // Not a skill folder.
    }

    const meta = parseSkillFrontmatter(content)
    if (meta.name !== entry.name) {
      invalid.push({
        id: entry.name,
        reason: `frontmatter name "${meta.name ?? ''}" must equal the folder name`
      })
      continue
    }
    if (!meta.description) {
      invalid.push({ id: entry.name, reason: 'frontmatter description is required' })
      continue
    }
    const skillVersion = meta.metadata['skill-version']
    const apiVersion = meta.metadata['maek-page-api']
    if (!skillVersion || !apiVersion) {
      invalid.push({
        id: entry.name,
        reason: 'metadata skill-version and maek-page-api are required'
      })
      continue
    }

    skills.push({
      id: entry.name,
      displayName: meta.metadata['display-name'] || entry.name,
      description: meta.description,
      requestStarter: meta.metadata['request-starter'] || `Use the ${entry.name} skill:`,
      requestHint: meta.metadata['request-hint'] || null,
      skillVersion,
      apiVersion,
      dir,
      files: await hashDirectory(dir)
    })
  }

  skills.sort((a, b) => a.id.localeCompare(b.id))
  return { skills, invalid }
}

// Manifest discovery: `<page>.maek.json` or a folder `maek.page.json` that
// declares which files a page reads and writes.

import { lstat, readFile, realpath, stat } from 'fs/promises'
import { basename, dirname, join } from 'path'
import { z } from 'zod'
import { badRequest, fsError, pageError } from './errors'
import { readDocument, type DocumentRef } from './documents'
import { isInside, posixJoin, resolveInWorkspace, toRelativePath, workspaceTarget } from './paths'

const ModulePath = z
  .string()
  .min(1)
  .max(4096)
  .refine((value) => !value.includes('\0') && !value.includes('\\'), {
    message: 'Module paths must use forward slashes'
  })
  .refine((value) => !value.startsWith('/') && !/^[a-zA-Z]:/.test(value), {
    message: 'Module paths must be relative'
  })
  .refine((value) => !value.split('/').some((segment) => segment === '..' || segment === '.maek'), {
    message: 'Module paths cannot leave the module or use .maek'
  })

export const CustomPageResource = z.object({
  path: ModulePath,
  format: z.enum(['json', 'text']),
  access: z.enum(['read', 'read-write']).default('read'),
  maxBytes: z
    .number()
    .int()
    .min(1)
    .max(8 * 1024 * 1024)
    .default(1024 * 1024),
  backup: z.object({ keep: z.number().int().min(0).max(100).default(20) }).default({ keep: 20 })
})

export const CustomPageManifest = z
  .object({
    schemaVersion: z.literal(1),
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
    title: z.string().min(1).max(120),
    entry: ModulePath,
    assetsRoot: ModulePath.default('.'),
    resources: z.record(z.string().regex(/^[a-z][a-z0-9-]{0,63}$/), CustomPageResource)
  })
  .refine((value) => Object.keys(value.resources).length <= 64, {
    message: 'A custom page can declare at most 64 resources'
  })

export type CustomPageManifest = z.infer<typeof CustomPageManifest>
export type CustomPageResource = z.infer<typeof CustomPageResource>

export interface ResolvedResource {
  name: string
  relativePath: string
  absolutePath: string
  definition: CustomPageResource
}

export interface ManifestPage {
  manifest: CustomPageManifest
  assetsRootReal: string
  resources: Map<string, ResolvedResource>
}

async function existingFile(candidate: string): Promise<boolean> {
  return (await lstat(candidate).catch(() => null))?.isFile() === true
}

async function findManifest(entryAbsolute: string): Promise<{
  absolutePath: string
  forThisPage: boolean
  manifest: CustomPageManifest
} | null> {
  const candidates = [
    { absolutePath: `${entryAbsolute}.maek.json`, forThisPage: true },
    { absolutePath: join(dirname(entryAbsolute), 'maek.page.json'), forThisPage: false }
  ]
  for (const candidate of candidates) {
    if (!(await existingFile(candidate.absolutePath))) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(await readFile(candidate.absolutePath, 'utf8'))
    } catch (error) {
      throw badRequest(
        `Invalid custom page manifest: ${error instanceof Error ? error.message : String(error)}`
      )
    }
    const result = CustomPageManifest.safeParse(parsed)
    if (!result.success)
      throw badRequest(
        `Invalid custom page manifest ${basename(candidate.absolutePath)}: ${result.error.issues
          .map((issue) => `${issue.path.join('.') || 'manifest'}: ${issue.message}`)
          .join('; ')}`
      )
    return { ...candidate, manifest: result.data }
  }
  return null
}

/**
 * Finds the manifest that governs `entry`. `<page>.maek.json` must name this
 * page. A folder `maek.page.json` belongs to its `entry` only, so any other
 * HTML in that folder opens as a free page (returns null).
 */
export async function loadManifestPage(
  root: string,
  entry: string,
  entryAbsolute: string
): Promise<ManifestPage | null> {
  const found = await findManifest(entryAbsolute)
  if (!found) return null
  const manifestDirectory = toRelativePath(root, dirname(found.absolutePath))
  if (posixJoin(manifestDirectory, found.manifest.entry) !== entry) {
    if (!found.forThisPage) return null
    throw badRequest('Custom page manifest entry does not match this HTML file')
  }

  const assetsRoot = await resolveInWorkspace(
    root,
    posixJoin(manifestDirectory, found.manifest.assetsRoot)
  )
  const assetsInfo = await stat(assetsRoot).catch((error) => {
    throw fsError(error, 'Custom page assetsRoot')
  })
  if (!assetsInfo.isDirectory()) throw badRequest('Custom page assetsRoot is not a directory')
  const assetsRootReal = await realpath(assetsRoot)
  if (!isInside(assetsRootReal, await realpath(entryAbsolute)))
    throw badRequest('Custom page entry is outside assetsRoot')

  const resources = new Map<string, ResolvedResource>()
  for (const [name, definition] of Object.entries(found.manifest.resources)) {
    const relativePath = posixJoin(manifestDirectory, definition.path)
    const absolutePath = await workspaceTarget(root, relativePath)
    const info = await lstat(absolutePath).catch((error) => {
      throw fsError(error, `Custom page resource ${name}`)
    })
    if (!info.isFile()) throw badRequest(`${name} is not a regular file`)
    if (info.size > definition.maxBytes)
      throw pageError(413, 'too_large', `${name} exceeds its size limit`)
    resources.set(name, { name, relativePath, absolutePath, definition })
  }
  return { manifest: found.manifest, assetsRootReal, resources }
}

export function resourceRef(root: string, resource: ResolvedResource): DocumentRef {
  return {
    label: resource.name,
    absolutePath: resource.absolutePath,
    format: resource.definition.format,
    maxBytes: resource.definition.maxBytes,
    validate: () => workspaceTarget(root, resource.relativePath)
  }
}

/**
 * Re-checks containment on every operation. A resource can be replaced after
 * mount, and keeping only the formerly-safe absolute path would let a later
 * symlink swap escape the workspace.
 */
export async function readResource(
  root: string,
  resource: ResolvedResource
): Promise<Awaited<ReturnType<typeof readDocument>>> {
  await workspaceTarget(root, resource.relativePath)
  return readDocument(resourceRef(root, resource))
}

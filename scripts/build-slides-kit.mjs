// Builds the slides editor kit that the maek-slides skill copies into a
// workspace: resources/agent-skills/maek-slides/kit/{maek-slides.js,maek-slides.css,VERSION,
// THIRD_PARTY_NOTICES.txt}.
//
//   npm run build:slides-kit          build
//   node scripts/build-slides-kit.mjs --check   fail when the committed kit is stale
//
// The bundle is committed. VERSION holds the kit version and a hash of every
// source that goes into it (kit code, the app's Markdown extensions, the deck
// templates, the editor package versions), so the check catches a kit that
// was not rebuilt after the app's editor code changed.

import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { noticesFor, packageFolder } from './third-party-notices.mjs'

export const KIT_VERSION = '1.1.1'

const root = resolve(import.meta.dirname, '..')
const kitDir = join(root, 'resources/agent-skills/maek-slides/kit')
const SOURCES = [
  'src/slides-kit',
  'src/renderer/features/editor/extensions/markdown.ts',
  'src/renderer/features/editor/extensions/markdownComment.ts',
  'src/renderer/features/editor/extensions/taskListMarkdown.ts',
  'src/renderer/features/editor/extensions/image/imageMarkdown.ts',
  'src/renderer/features/editor/extensions/image/imageSchema.ts',
  'src/shared/frontmatter.ts',
  'src/shared/noteMedia.ts',
  'resources/agent-skills/maek-slides/templates/decks',
  'scripts/build-slides-kit.mjs',
  'scripts/third-party-notices.mjs',
  'scripts/licenses'
]
const PACKAGES = [
  '@tiptap/core',
  '@tiptap/starter-kit',
  '@tiptap/extension-table',
  '@tiptap/extension-image',
  'tiptap-markdown',
  'markdown-it',
  'yaml'
]

async function files(path) {
  const absolute = join(root, path)
  try {
    const entries = await readdir(absolute, { withFileTypes: true })
    const nested = await Promise.all(entries.map((entry) => files(join(path, entry.name))))
    return nested.flat()
  } catch (error) {
    if (error.code === 'ENOTDIR') return [path]
    throw error
  }
}

export async function sourceHash() {
  const hash = createHash('sha256')
  const all = (await Promise.all(SOURCES.map(files))).flat().sort()
  for (const file of all) {
    hash.update(relative(root, join(root, file)))
    hash.update(await readFile(join(root, file)))
  }
  for (const name of PACKAGES) {
    const pkg = JSON.parse(await readFile(join(root, 'node_modules', name, 'package.json'), 'utf8'))
    hash.update(`${name}@${pkg.version}`)
  }
  return hash.digest('hex').slice(0, 16)
}

const stamp = async () => `${KIT_VERSION} ${await sourceHash()}`

if (process.argv.includes('--check')) {
  const expected = await stamp()
  const actual = (await readFile(join(kitDir, 'VERSION'), 'utf8').catch(() => '')).trim()
  if (actual !== expected) {
    console.error(
      `maek-slides kit is stale (${actual || 'missing'} ≠ ${expected}). Run npm run build:slides-kit.`
    )
    process.exit(1)
  }
  console.log(`maek-slides kit ${expected} is current`)
} else if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const version = await stamp()
  const banner = `/* maek-slides kit ${version}. Generated; do not edit. MIT License; includes other software, see THIRD_PARTY_NOTICES.txt. */`
  const { metafile } = await build({
    entryPoints: { 'maek-slides': join(root, 'src/slides-kit/index.ts') },
    outdir: kitDir,
    bundle: true,
    minify: true,
    format: 'iife',
    platform: 'browser',
    target: 'chrome120',
    loader: { '.md': 'text' },
    define: { __KIT_VERSION__: JSON.stringify(KIT_VERSION) },
    banner: { js: banner, css: banner },
    // The packages' own comments are incomplete; the notice file has every license in full.
    legalComments: 'none',
    metafile: true,
    logLevel: 'warning'
  })
  const bundled = Object.values(metafile.outputs)
    .flatMap((output) => Object.entries(output.inputs))
    .filter(([, input]) => input.bytesInOutput > 0)
    .map(([path]) => packageFolder(resolve(path)))
    .filter(Boolean)
  const license = await readFile(join(root, 'src/slides-kit/LICENSE'), 'utf8')
  await writeFile(
    join(kitDir, 'THIRD_PARTY_NOTICES.txt'),
    noticesFor(
      bundled,
      `THE MAEK-SLIDES KIT\n\n${license.trim()}\n\nThe kit contains the software listed below, each part under its own license.`
    )
  )
  await writeFile(join(kitDir, 'VERSION'), `${version}\n`)
  console.log(`built maek-slides kit ${version}`)
}

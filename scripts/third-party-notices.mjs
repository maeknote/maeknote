// Lists the software that ships inside a build, with its license texts, and stops the build when
// a package has a license nobody has looked at. electron.vite.config.ts uses it for the app and
// build-slides-kit.mjs for the slides kit.

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

// electron-vite bundles this file into a temporary config in the repository root.
const here = import.meta.dirname
const root = existsSync(join(here, 'package-lock.json')) ? here : resolve(here, '..')

/** Licenses that let a package ship inside an AGPL-3.0 app. */
const ALLOWED = new Set([
  '0BSD',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'GPL-3.0-or-later',
  'ISC',
  'MIT',
  'Python-2.0',
  'Unlicense',
  'Zlib'
])

/** Read from the package's own files, because its manifest does not say. */
const DECLARED = { khroma: 'MIT' }

/** Read from the project's repository, because the package has no license file. */
const COPYRIGHT = { 'react-arborist': '2022 Brim Data' }

const readText = (file) => readFileSync(file, 'utf8').replace(/\r\n?/g, '\n').trim()
const standardText = (name) => readText(join(root, 'scripts/licenses', `${name}.txt`))

/** Terms that a package's own license files do not contain. */
const EXTRA_TEXTS = {
  elkjs: () => [standardText('GPL-3.0')],
  // Read from the name table of the font files. The LICENSE in the package covers the code only.
  katex: () => [
    'The KaTeX fonts:\n\n' +
      'Copyright (c) 2009-2010, Design Science, Inc. (<www.mathjax.org>)\n' +
      'Copyright (c) 2014-2018 Khan Academy (<www.khanacademy.org>),\n' +
      'with Reserved Font Names KaTeX_AMS, KaTeX_Caligraphic, KaTeX_Fraktur, KaTeX_Main,\n' +
      'KaTeX_Math, KaTeX_SansSerif, KaTeX_Script, KaTeX_Size1, KaTeX_Size2, KaTeX_Size3,\n' +
      'KaTeX_Size4, KaTeX_Typewriter.\n\n' +
      'This Font Software is licensed under the SIL Open Font License, Version 1.1.\n\n' +
      standardText('OFL-1.1')
  ]
}

/** The folder of the package a bundled file came from, or null for the app's own code. */
export function packageFolder(moduleId) {
  const path = moduleId
    .replace(/^\0/, '')
    .replace(/[?#].*$/, '')
    .replaceAll('\\', '/')
  const match = /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(path)
  return match && existsSync(join(match[1], 'package.json')) ? match[1] : null
}

/** The folder Node would load `name` from, starting at a package folder. */
function dependencyFolder(name, from) {
  for (let folder = from; ; folder = dirname(folder)) {
    const candidate = join(folder, 'node_modules', name)
    if (existsSync(join(candidate, 'package.json'))) return candidate
    if (folder === root || folder === dirname(folder)) return null
  }
}

/** `folders` plus everything they depend on. Some packages ship with their dependencies built in. */
function withDependencies(folders) {
  const found = new Set(folders)
  for (const folder of found) {
    const { dependencies } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
    for (const name of Object.keys(dependencies ?? {})) {
      if (name.startsWith('@types/')) continue // no code in them
      const dependency = dependencyFolder(name, folder)
      if (dependency) found.add(dependency)
    }
  }
  found.delete(root)
  return [...found]
}

function licenseTexts(folder) {
  const isLicense = /^(licen[cs]e|copying|unlicense|notice|copyright)([-_.].*)?$/i
  const inFolder = (path) =>
    readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
      if (entry.isFile())
        return isLicense.test(entry.name) ? [readText(join(path, entry.name))] : []
      // PDF.js keeps the licenses of its fonts and decoders next to them.
      const nested = path === folder && entry.isDirectory() && entry.name !== 'node_modules'
      return nested ? inFolder(join(path, entry.name)) : []
    })
  return inFolder(folder)
}

export function describePackage(folder) {
  const { name, version, license, author, repository, homepage } = JSON.parse(
    readFileSync(join(folder, 'package.json'), 'utf8')
  )
  const texts = [...licenseTexts(folder), ...(EXTRA_TEXTS[name]?.() ?? [])]
  const declared = DECLARED[name] ?? license
  const usable = usableLicense(declared)
  if (!texts.length && usable) {
    const holder = COPYRIGHT[name] ?? (typeof author === 'string' ? author : author?.name)
    texts.push(`Copyright (c) ${holder ?? `${name} contributors`}\n\n${standardText(usable)}`)
  }
  const url = (typeof repository === 'string' ? repository : repository?.url) ?? homepage ?? ''
  return {
    name,
    version,
    declared,
    license: usable,
    texts: [...new Set(texts)],
    source: url
      .replace(/^git\+/, '')
      .replace(/^(git|ssh):\/\/(git@)?/, 'https://')
      .replace(/^(github:)?([\w.-]+\/[\w.-]+)$/, 'https://github.com/$2')
      .replace(/\.git$/, '')
  }
}

/** The first option of an SPDX expression whose parts are all allowed, or null. */
export function usableLicense(expression) {
  if (typeof expression !== 'string') return null
  const options = expression.replace(/[()]/g, '').split(' OR ')
  return (
    options.find((option) => option.split(' AND ').every((part) => ALLOWED.has(part.trim()))) ??
    null
  )
}

const RULE = '='.repeat(80)

/** The notice file for the packages in `folders`. Throws on a license that is not allowed. */
export function noticesFor(folders, introduction) {
  const packages = withDependencies(folders)
    .map(describePackage)
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  const unknown = packages.filter((entry) => !entry.license)
  if (unknown.length) {
    const list = unknown.map((entry) => `  ${entry.name} ${entry.version}: ${entry.declared}`)
    throw new Error(
      `These packages would ship with a license that is not on the list:\n${list.join('\n')}\n` +
        'Read the license. Then add it to ALLOWED in scripts/third-party-notices.mjs, or drop the package.'
    )
  }
  // Packages of one project carry the same text; print it once.
  const groups = new Map()
  for (const entry of packages) {
    const key = JSON.stringify([entry.license, entry.texts])
    groups.set(key, [...(groups.get(key) ?? []), entry])
  }
  const sections = [...groups.values()].map((group) => {
    const names = [...new Set(group.map((entry) => `${entry.name} ${entry.version}`))]
    const sources = [...new Set(group.map((entry) => entry.source).filter(Boolean))]
    const heading = [...names, `License: ${group[0].license}`, ...sources].join('\n')
    return [RULE, heading, RULE, '', group[0].texts.join(`\n\n${'-'.repeat(80)}\n\n`)].join('\n')
  })
  return `${introduction.trim()}\n\n${sections.join('\n\n')}\n`
}

const APP_INTRODUCTION = `
THIRD-PARTY SOFTWARE IN MAEK NOTE

Maek Note itself is free software under the GNU Affero General Public License, version 3 or
later. It contains the software listed below, each part under its own license.

Electron and Chromium come with their own files: LICENSE.electron.txt and
LICENSES.chromium.html, in the same folder as this one.

src/renderer/features/editor/components/preview/pdfTextLayerSelection.ts is adapted from PDF.js
(Apache-2.0, listed under pdfjs-dist).
`

/**
 * Vite plugin that writes THIRD_PARTY_NOTICES.txt next to the main, preload and renderer builds.
 * Add the same instance to all three: each one adds what it bundled.
 */
export function thirdPartyNotices() {
  // electron-builder copies the production dependencies into the app without bundling them.
  const folders = new Set([root])
  return {
    name: 'third-party-notices',
    // The dev server never bundles the renderer, so a list made there would be incomplete.
    apply: (_config, { mode }) => mode === 'production',
    writeBundle(options, bundle) {
      for (const output of Object.values(bundle))
        for (const id of output.moduleIds ?? []) {
          const folder = packageFolder(id)
          if (folder) folders.add(folder)
        }
      writeFileSync(
        join(dirname(options.dir), 'THIRD_PARTY_NOTICES.txt'),
        noticesFor(folders, APP_INTRODUCTION)
      )
    }
  }
}

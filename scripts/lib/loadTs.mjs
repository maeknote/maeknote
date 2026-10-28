// Load a TypeScript module into the test process.
//
// The repo has no TS-aware test runner, which pushed earlier tests into
// asserting on source text with regexes. esbuild is already a dependency, so
// tests can bundle the real module and exercise its actual behaviour instead.

import { build } from 'esbuild'
import { resolve } from 'node:path'

const cache = new Map()

/**
 * Bundle a TS entry point and import it.
 *
 * `platform: 'neutral'` keeps Node built-ins external so a module that touches
 * `fs` or `path` still loads. Type-only imports (`import type`) are erased by
 * esbuild, so modules that only import types from aliased paths need no alias
 * configuration.
 */
export async function loadTs(entryPath, { alias = {} } = {}) {
  const absolute = resolve(process.cwd(), entryPath)
  const cacheKey = `${absolute}|${JSON.stringify(alias)}`
  if (cache.has(cacheKey)) return cache.get(cacheKey)

  const result = await build({
    entryPoints: [absolute],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    target: 'node20',
    alias: { '@shared': resolve('src/shared'), ...alias },
    external: ['node:*', 'fs', 'fs/promises', 'path', 'os', 'crypto', 'electron', 'chokidar']
  })

  const code = result.outputFiles[0].text
  const url = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
  const loaded = await import(url)
  cache.set(cacheKey, loaded)
  return loaded
}

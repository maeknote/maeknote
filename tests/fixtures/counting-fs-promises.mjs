// fs/promises with a counting readdir, for tests/unit/workspace-scan.test.mjs.
// Bundled in place of `fs/promises` through a loadTs alias. The real module is
// loaded with a computed id so esbuild does not alias it back to this file.
import { createRequire } from 'node:module'

const real = createRequire(`${process.cwd()}/`)(['node:fs', 'promises'].join('/'))

/** Active probe, or null. Set by the test. */
export const readdirProbe = (globalThis.__maekReaddirProbe ??= { stats: null })

export const readdir = (...args) => {
  const stats = readdirProbe.stats
  if (!stats) return real.readdir(...args)
  stats.calls++
  stats.inFlight++
  stats.maxInFlight = Math.max(stats.maxInFlight, stats.inFlight)
  return real.readdir(...args).finally(() => stats.inFlight--)
}

export const {
  access,
  appendFile,
  chmod,
  copyFile,
  cp,
  lstat,
  mkdir,
  mkdtemp,
  open,
  opendir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  rmdir,
  stat,
  symlink,
  unlink,
  utimes,
  writeFile
} = real
export const constants = real.constants
export default { ...real, readdir }

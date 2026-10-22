// Shared ignore patterns for workspace traversal.
//
// The scanner, the file watcher worker, and the database manifest scan each
// walk the same workspace tree and must agree on what to skip. Keeping the
// heavy-directory list here prevents the three from drifting apart — a drift
// that previously let Python virtualenvs (~32k entries in a real workspace)
// into the file tree while `node_modules` was correctly excluded.

/**
 * Directory names that hold dependency trees, build output, or tool caches.
 *
 * These are never user-authored notes, and a single one can hold tens of
 * thousands of entries. Every workspace walk skips them.
 *
 * Only unambiguous names belong here. Generic names a user might pick for a
 * real folder (`env`, `target`, `vendor`, `lib`) are deliberately excluded.
 */
export const HEAVY_DIRECTORY_NAMES = [
  // JS / TS
  'node_modules',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.turbo',
  'coverage',
  // Python — `site-packages` also catches virtualenvs with non-standard
  // directory names (e.g. `.venv_pymupdf`), which the exact names below miss.
  '.venv',
  'venv',
  '.virtualenv',
  'virtualenv',
  'site-packages',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.ruff_cache',
  '.tox',
  '.ipynb_checkpoints',
  // VCS
  '.git',
  '.svn',
  '.hg',
  // Other toolchains
  '.gradle',
  'Pods',
  '.terraform',
  '.cache',
  // Editors
  '.vscode',
  '.idea'
] as const

/** Temporary siblings used while atomically replacing a document. */
export function isAtomicTempFileName(name: string): boolean {
  return name.startsWith('.') && name.endsWith('.maek-tmp')
}

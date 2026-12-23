import { nameKey } from '@shared/pathKey'
// Live file-name validation for inline rename/create, modelled on VS Code's
// `validateFileName` + `getWellFormedFileName` + `isValidBasename`.
//
// Errors block submission; warnings are shown but allow it. Sibling comparison
// is case-insensitive on macOS, NFC-normalized (macOS stores Korean names in NFD),
// and excludes the entry being renamed.

export type ValidationSeverity = 'error' | 'warning'

export interface ValidationMessage {
  severity: ValidationSeverity
  message: string
}

export interface ValidateFileNameInput {
  /** The candidate name (as typed, before trimming). */
  name: string
  /** The entry's current name, so a case-only rename of itself is allowed. */
  currentName?: string
  /** Sibling names in the same folder (excluding the entry being renamed). */
  siblings: readonly string[]
  /** Whether the entry is a directory (affects the ".md dropped" warning). */
  isDir?: boolean
  /** Whether hidden files are currently shown (affects the dotfile warning). */
  showHiddenFiles?: boolean
}

const MAX_NAME_BYTES = 255

function utf8ByteLength(value: string): number {
  // TextEncoder is available in both the renderer and Node test runtime.
  return new TextEncoder().encode(value).length
}

/**
 * Returns the first error, or a warning, or null when the name is clean.
 * Errors take priority over warnings.
 */
export function validateFileName(input: ValidateFileNameInput): ValidationMessage | null {
  const { name, currentName, siblings, isDir = false, showHiddenFiles = false } = input

  // getWellFormedFileName: trim surrounding whitespace for the structural
  // checks, but keep `name` for the whitespace warning.
  const trimmed = name.trim()

  // --- Errors ---
  if (trimmed.length === 0) {
    return { severity: 'error', message: 'A file or folder name must be provided.' }
  }
  if (name.includes('/')) {
    return { severity: 'error', message: 'A name can\u2019t contain "/".' }
  }
  if (trimmed === '.' || trimmed === '..') {
    return { severity: 'error', message: 'This name is reserved. Choose a different name.' }
  }
  if (utf8ByteLength(trimmed) > MAX_NAME_BYTES) {
    return { severity: 'error', message: 'This name is too long.' }
  }
  // Sibling conflict (case-insensitive, NFC), excluding self.
  const selfKey = currentName !== undefined ? nameKey(currentName) : null
  const candidateKey = nameKey(trimmed)
  if (candidateKey !== selfKey && siblings.some((s) => nameKey(s) === candidateKey)) {
    return { severity: 'error', message: `"${trimmed}" already exists in this folder.` }
  }

  // --- Warnings ---
  if (name !== trimmed) {
    return { severity: 'warning', message: 'The name starts or ends with a space.' }
  }
  if (trimmed.startsWith('.') && !showHiddenFiles) {
    return {
      severity: 'warning',
      message: 'Names starting with "." are hidden in the tree.'
    }
  }
  if (
    !isDir &&
    currentName !== undefined &&
    currentName.toLowerCase().endsWith('.md') &&
    !trimmed.toLowerCase().endsWith('.md')
  ) {
    return {
      severity: 'warning',
      message: 'Without ".md" this note opens as a plain file.'
    }
  }

  return null
}

// Move Validation - Pre-flight checks before moving files
// Ensures moves are safe before executing

import { existsSync, statSync, accessSync, constants } from 'fs'
import { dirname, normalize, sep } from 'path'
import type { MoveErrorCode } from '../../shared/types'

interface ValidationResult {
  valid: boolean
  errorCode?: MoveErrorCode
  errorMessage?: string
}

/**
 * Whether two paths refer to the same on-disk entry.
 *
 * On a case-insensitive volume (macOS APFS/HFS+), a case-only rename like
 * `note.md` → `Note.md` makes the destination "exist" (it resolves to the
 * source). Comparing `dev`/`ino` plus the lower-cased paths tells a case-only
 * rename of the same file apart from a genuine conflict with a different file.
 */
function isSameEntry(source: string, dest: string): boolean {
  if (source.toLowerCase() !== dest.toLowerCase()) return false
  try {
    const a = statSync(source)
    const b = statSync(dest)
    return a.dev === b.dev && a.ino === b.ino
  } catch {
    return false
  }
}

/**
 * Validates a file/folder move operation before execution.
 *
 * Checks:
 * 1. Source exists
 * 2. No name conflict at destination
 * 3. No self-reference (moving folder into itself)
 * 4. Write permission at destination
 */
export function validateMove(sourcePath: string, destPath: string): ValidationResult {
  // 1. Check if source exists
  if (!existsSync(sourcePath)) {
    return {
      valid: false,
      errorCode: 'NOT_FOUND',
      errorMessage: 'Source file not found'
    }
  }

  // 2. Check for name conflict at destination. A case-only rename of the same
  // entry (note.md -> Note.md) resolves to the source on a case-insensitive
  // volume, so it must not be treated as a conflict.
  if (existsSync(destPath) && !isSameEntry(sourcePath, destPath)) {
    return {
      valid: false,
      errorCode: 'NAME_CONFLICT',
      errorMessage: 'A file with the same name already exists'
    }
  }

  // 3. Prevent self-reference (folder into its own child)
  const sourceStats = statSync(sourcePath)
  if (sourceStats.isDirectory()) {
    const normalizedDest = normalize(destPath)
    const normalizedSource = normalize(sourcePath)
    if (normalizedDest.startsWith(normalizedSource + sep)) {
      return {
        valid: false,
        errorCode: 'SELF_REFERENCE',
        errorMessage: 'Cannot move a folder into itself'
      }
    }
  }

  // 4. Check write permission on destination directory
  const destDir = dirname(destPath)
  try {
    accessSync(destDir, constants.W_OK)
  } catch {
    return {
      valid: false,
      errorCode: 'PERMISSION_DENIED',
      errorMessage: 'No write permission for the destination folder'
    }
  }

  return { valid: true }
}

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
      errorMessage: '원본 파일을 찾을 수 없습니다',
    }
  }

  // 2. Check for name conflict at destination
  if (existsSync(destPath)) {
    return {
      valid: false,
      errorCode: 'NAME_CONFLICT',
      errorMessage: '같은 이름의 파일이 이미 존재합니다',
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
        errorMessage: '폴더를 자신의 하위로 이동할 수 없습니다',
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
      errorMessage: '대상 폴더에 쓰기 권한이 없습니다',
    }
  }

  return { valid: true }
}

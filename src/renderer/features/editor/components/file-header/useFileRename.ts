import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { parseFileName } from '@renderer/lib/fileName'

export interface UseFileRenameOptions {
  /** Current file or folder name, including the extension for files. */
  fileName: string
  /** Persists the new full name. Throw (or reject) to roll the input back. */
  onRename: (newFileName: string) => Promise<void>
  /**
   * Keep the extension fixed and edit only the stem. Database and meeting
   * folders pass false so dots in their names are not treated as extensions.
   */
  preserveExtension?: boolean
  /** Read-only names (e.g. managed settings folders) never commit. */
  disabled?: boolean
}

export interface FileRename {
  value: string
  /** Fixed extension shown next to the input (e.g. ".md"), or "". */
  extension: string
  isSubmitting: boolean
  inputRef: RefObject<HTMLInputElement | null>
  onChange: (value: string) => void
  onBlur: () => void
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
}

function splitName(
  fileName: string,
  preserveExtension: boolean
): { stem: string; extension: string } {
  if (!preserveExtension) return { stem: fileName, extension: '' }
  return { stem: parseFileName(fileName).stem, extension: parseFileName(fileName).extension }
}

/**
 * Shared rename behaviour for the file header: Enter commits, Escape reverts
 * without committing, blur commits, and a failed rename rolls back.
 */
export function useFileRename({
  fileName,
  onRename,
  preserveExtension = true,
  disabled = false
}: UseFileRenameOptions): FileRename {
  const { stem, extension } = splitName(fileName, preserveExtension)
  const [value, setValue] = useState(stem)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  // Escape blurs the input; that blur must not commit the discarded value.
  const skipNextCommit = useRef(false)

  useEffect(() => {
    setValue(stem)
  }, [stem])

  const onBlur = useCallback(async () => {
    if (skipNextCommit.current) {
      skipNextCommit.current = false
      setValue(stem)
      return
    }
    const trimmed = value.trim()
    if (disabled || !trimmed || trimmed === stem) {
      setValue(stem)
      return
    }
    setIsSubmitting(true)
    try {
      await onRename(trimmed + extension)
    } catch {
      setValue(stem)
    } finally {
      setIsSubmitting(false)
    }
  }, [value, stem, extension, onRename, disabled])

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        inputRef.current?.blur()
      } else if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        skipNextCommit.current = true
        setValue(stem)
        inputRef.current?.blur()
      }
    },
    [stem]
  )

  return {
    value,
    extension,
    isSubmitting,
    inputRef,
    onChange: setValue,
    onBlur: () => void onBlur(),
    onKeyDown
  }
}

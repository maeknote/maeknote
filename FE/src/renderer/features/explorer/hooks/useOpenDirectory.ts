import { useState, useCallback } from 'react'
import type { ScanResult } from '@shared/types'

interface UseOpenDirectoryReturn {
  /** Opens the directory picker dialog and scans the selected folder */
  openDirectory: () => Promise<ScanResult | null>
  /** True while the dialog is open or scanning is in progress */
  isLoading: boolean
  /** Error message if the operation failed */
  error: string | null
  /** Clear any existing error */
  clearError: () => void
}

/**
 * Hook for opening a directory and scanning its contents.
 * Wraps the IPC call with loading and error state management.
 */
export function useOpenDirectory(): UseOpenDirectoryReturn {
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const clearError = useCallback(() => {
    setError(null)
  }, [])

  const openDirectory = useCallback(async (): Promise<ScanResult | null> => {
    setIsLoading(true)
    setError(null)

    try {
      const result = await window.api.openDirectory()

      if (!result.success) {
        // User cancelled - not an error, just return null
        if (result.cancelled) {
          return null
        }
        // Actual error occurred
        setError(result.error)
        return null
      }

      return result.data
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to open directory'
      setError(errorMessage)
      console.error('[useOpenDirectory] Error:', err)
      return null
    } finally {
      setIsLoading(false)
    }
  }, [])

  return {
    openDirectory,
    isLoading,
    error,
    clearError,
  }
}

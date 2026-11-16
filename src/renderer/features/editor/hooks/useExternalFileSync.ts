import { useEffect } from 'react'
import { syncTabFromDisk } from '../services/externalFileSync'
import { recordAsyncLoadError } from '@renderer/shared/diagnostics/diagnostics'

export function useExternalFileSync(): void {
  useEffect(
    () =>
      window.api.onFileContentChanged((path) => {
        void syncTabFromDisk(path, 'watcher').catch((error) =>
          recordAsyncLoadError('external-sync', error)
        )
      }),
    []
  )
}

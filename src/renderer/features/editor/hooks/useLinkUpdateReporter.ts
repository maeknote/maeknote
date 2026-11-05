import { useCallback } from 'react'
import type { LinksUpdated } from '@shared/types'
import { useToast } from '@renderer/shared/components'
import { finishLinkUpdate } from '../services/linkUpdates'

/**
 * For rename/move results that carry `linksUpdated`: reloads the rewritten
 * open notes and shows "Updated links in N notes".
 */
export function useLinkUpdateReporter(): (update: LinksUpdated | undefined) => Promise<void> {
  const { showToast } = useToast()
  return useCallback(
    (update) => finishLinkUpdate(update, (message) => showToast(message, 'info')),
    [showToast]
  )
}

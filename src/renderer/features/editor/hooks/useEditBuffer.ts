import { useEffect, useLayoutEffect, useRef } from 'react'
import { registerEditBuffer, type EditBuffer } from '../services/editBuffers'

/**
 * Register component-local input with the save pipeline. The callbacks may
 * change every render; the registration follows the latest ones.
 */
export function useEditBuffer(sessionId: string | undefined, buffer: EditBuffer): void {
  const ref = useRef(buffer)
  useLayoutEffect(() => {
    ref.current = buffer
  })

  useEffect(() => {
    if (!sessionId) return
    return registerEditBuffer(sessionId, {
      flush: () => ref.current.flush(),
      discard: () => ref.current.discard(),
      hasPending: () => ref.current.hasPending()
    })
  }, [sessionId])
}

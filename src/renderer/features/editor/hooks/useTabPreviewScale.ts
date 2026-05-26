import { useCallback, type Dispatch, type SetStateAction } from 'react'
import { useTabStore } from '../stores/tabStore'

export function useTabPreviewScale(
  tabId: string,
  defaultScale = 1
): [number, Dispatch<SetStateAction<number>>] {
  const scale = useTabStore((state) => state.previewScalesByTabId[tabId] ?? defaultScale)
  const updatePreviewScale = useTabStore((state) => state.updatePreviewScale)

  const setScale: Dispatch<SetStateAction<number>> = useCallback(
    (nextScale) => {
      const currentScale = useTabStore.getState().previewScalesByTabId[tabId] ?? defaultScale
      const resolvedScale = typeof nextScale === 'function' ? nextScale(currentScale) : nextScale
      updatePreviewScale(tabId, resolvedScale)
    },
    [defaultScale, tabId, updatePreviewScale]
  )

  return [scale, setScale]
}

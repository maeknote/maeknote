import { createContext, useContext, useEffect } from 'react'

/** Set by PreviewPane; format panes report their render memory estimate through it. */
export const PreviewRenderBytesContext = createContext<(bytes: number) => void>(() => {})

/**
 * Report the memory this preview holds besides its source bytes. The value is
 * an estimate (see PreviewResourceReport) and is cleared on unmount.
 */
export function useReportRenderBytes(bytes: number): void {
  const report = useContext(PreviewRenderBytesContext)
  useEffect(() => {
    report(bytes)
  }, [bytes, report])
  useEffect(() => () => report(0), [report])
}

/** Bytes held by a JavaScript string (UTF-16). */
export function stringBytes(value: string | null | undefined): number {
  return (value?.length ?? 0) * 2
}

import { useEffect, useState, type ComponentType } from 'react'
import type { PreviewFormatProps } from './types'

/**
 * Preview renderers that pull in large libraries (PDF.js, Mammoth, JSZip,
 * SheetJS). Each is a separate chunk, loaded the first time that format is
 * shown and kept for the rest of the session.
 */
const loaders = {
  pdf: () => import('./PdfPreviewPane').then((module) => module.PdfPreviewPane),
  docx: () => import('./DocxPreviewPane').then((module) => module.DocxPreviewPane),
  pptx: () => import('./PptxFlatPreviewPane').then((module) => module.PptxFlatPreviewPane),
  xlsx: () => import('./XlsxPreviewPane').then((module) => module.XlsxPreviewPane)
} satisfies Record<string, () => Promise<ComponentType<PreviewFormatProps>>>

export type LazyPreviewRenderer = keyof typeof loaders

const loaded = new Map<LazyPreviewRenderer, ComponentType<PreviewFormatProps>>()
const pending = new Map<LazyPreviewRenderer, Promise<ComponentType<PreviewFormatProps>>>()

function loadRenderer(kind: LazyPreviewRenderer): Promise<ComponentType<PreviewFormatProps>> {
  let promise = pending.get(kind)
  if (!promise) {
    promise = loaders[kind]().then(
      (component) => {
        loaded.set(kind, component)
        pending.delete(kind)
        return component
      },
      (error: unknown) => {
        // A failed chunk load is retried the next time the format is opened.
        pending.delete(kind)
        throw error
      }
    )
    pending.set(kind, promise)
  }
  return promise
}

interface PreviewRendererState {
  Renderer: ComponentType<PreviewFormatProps> | null
  error: string | null
}

/** The renderer component for `kind`, or null while its chunk loads. */
export function usePreviewRenderer(kind: LazyPreviewRenderer | null): PreviewRendererState {
  const [state, setState] = useState<{ kind: LazyPreviewRenderer | null } & PreviewRendererState>(
    () => ({ kind, Renderer: kind ? (loaded.get(kind) ?? null) : null, error: null })
  )

  useEffect(() => {
    if (!kind || loaded.has(kind)) return
    let cancelled = false
    loadRenderer(kind).then(
      (Renderer) => {
        if (!cancelled) setState({ kind, Renderer, error: null })
      },
      (error: unknown) => {
        console.error(`[PreviewPane] failed to load the ${kind} renderer:`, error)
        if (!cancelled)
          setState({ kind, Renderer: null, error: 'Failed to load the preview renderer.' })
      }
    )
    return () => {
      cancelled = true
    }
  }, [kind])

  if (!kind) return { Renderer: null, error: null }
  const ready = loaded.get(kind)
  if (ready) return { Renderer: ready, error: null }
  return state.kind === kind ? state : { Renderer: null, error: null }
}

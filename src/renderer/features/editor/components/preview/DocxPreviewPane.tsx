import { useEffect, useState } from 'react'
import DOMPurify from 'dompurify'
import mammoth from 'mammoth'
import type { PreviewFormatProps } from './types'
import { PreviewLoadingView } from './PreviewLoadingView'
import { PreviewErrorView } from './PreviewErrorView'

interface DocxPreviewState {
  html: string | null
  warning: string | null
  error: string | null
}

export function DocxPreviewPane({ source }: PreviewFormatProps) {
  const [state, setState] = useState<DocxPreviewState>({
    html: null,
    warning: null,
    error: null,
  })

  useEffect(() => {
    let cancelled = false

    void mammoth
      .convertToHtml(
        { arrayBuffer: source.bytes },
        {
          externalFileAccess: false
        }
      )
      .then((result) => {
        if (cancelled) return
        setState({
          html: DOMPurify.sanitize(result.value, { USE_PROFILES: { html: true } }),
          warning: result.messages.map((message) => message.message).join(' ') || null,
          error: null,
        })
      })
      .catch((error: Error) => {
        if (cancelled) return
        setState({ html: null, warning: null, error: error.message })
      })

    return () => {
      cancelled = true
    }
  }, [source.bytes])

  if (state.error) {
    return <PreviewErrorView message={state.error} />
  }

  if (!state.html) {
    return <PreviewLoadingView label="Preparing document preview..." />
  }

  return (
    <div className="h-full overflow-auto bg-[#f5f1ea] px-6 py-6">
      <div className="mx-auto max-w-4xl rounded-2xl border border-[#d7cfbf] bg-white px-10 py-10 shadow-[0_24px_60px_rgba(56,45,28,0.08)]">
        {state.warning && (
          <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            {state.warning}
          </div>
        )}
        <div
          className={[
            'text-[15px] leading-7 text-neutral-ink',
            '[&_a]:text-maek-red [&_a]:underline',
            '[&_h1]:text-3xl [&_h1]:font-bold [&_h1]:mt-0 [&_h1]:mb-4',
            '[&_h2]:text-2xl [&_h2]:font-semibold [&_h2]:mt-8 [&_h2]:mb-3',
            '[&_h3]:text-xl [&_h3]:font-semibold [&_h3]:mt-6 [&_h3]:mb-2',
            '[&_p]:my-3',
            '[&_ul]:list-disc [&_ul]:pl-6 [&_ul]:my-3',
            '[&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:my-3',
            '[&_table]:w-full [&_table]:border-collapse [&_table]:my-5',
            '[&_td]:border [&_td]:border-neutral-200 [&_td]:px-3 [&_td]:py-2',
            '[&_th]:border [&_th]:border-neutral-200 [&_th]:px-3 [&_th]:py-2 [&_th]:bg-neutral-100',
            '[&_img]:max-w-full [&_img]:h-auto [&_img]:rounded-md'
          ].join(' ')}
          dangerouslySetInnerHTML={{ __html: state.html }}
        />
      </div>
    </div>
  )
}

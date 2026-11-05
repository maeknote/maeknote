import React, { useEffect, useState } from 'react'
import { getMermaidTheme, renderMermaid, type MermaidRenderResult } from '../../utils/mermaidRender'

const RENDER_DEBOUNCE_MS = 400

function useMermaidTheme(): 'default' | 'dark' {
  const [theme, setTheme] = useState(getMermaidTheme)
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(getMermaidTheme()))
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme']
    })
    return () => observer.disconnect()
  }, [])
  return theme
}

export function MermaidPreview({ code }: { code: string }): React.ReactElement {
  const theme = useMermaidTheme()
  const [result, setResult] = useState<MermaidRenderResult | null>(null)

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      void renderMermaid(code, theme).then((next) => {
        if (!cancelled) setResult(next)
      })
    }, RENDER_DEBOUNCE_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [code, theme])

  if (!code.trim()) {
    return <div className="mermaid-placeholder">Diagram preview appears here.</div>
  }
  if (result?.error) {
    return (
      <div className="mermaid-error">
        <div className="mermaid-error-title">Mermaid render error</div>
        <div className="mermaid-error-message">{result.error}</div>
      </div>
    )
  }
  if (result?.svg) {
    return <div className="mermaid-preview" dangerouslySetInnerHTML={{ __html: result.svg }} />
  }
  return <div className="mermaid-placeholder">Rendering diagram...</div>
}

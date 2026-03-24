import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import katex from 'katex'
import { useMemo } from 'react'

function renderMathPreview(latex: string): { html: string | null; error: string | null } {
  if (!latex.trim()) {
    return { html: null, error: null }
  }

  try {
    return {
      html: katex.renderToString(latex, {
        displayMode: true,
        throwOnError: true,
        strict: 'ignore'
      }),
      error: null
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid LaTeX'
    return { html: null, error: message }
  }
}

export function MathBlockView({
  node,
  updateAttributes,
  selected
}: NodeViewProps): React.ReactElement {
  const latex = typeof node.attrs.latex === 'string' ? node.attrs.latex : ''

  const preview = useMemo(() => renderMathPreview(latex), [latex])

  return (
    <NodeViewWrapper className={`tiptap-math-block ${selected ? 'is-selected' : ''}`}>
      <div className="math-block-shell" contentEditable={false}>
        <div className="math-block-header">
          <span className="math-block-label">Math Block</span>
          <span className="math-block-hint">Saved as raw $$...$$ Markdown</span>
        </div>

        <textarea
          className="math-block-source"
          value={latex}
          placeholder="Type LaTeX..."
          spellCheck={false}
          onChange={(event) => updateAttributes({ latex: event.target.value })}
        />

        <div className="math-block-preview-shell">
          {preview.error ? (
            <div className="math-block-error">
              <div className="math-block-error-title">KaTeX render error</div>
              <div className="math-block-error-message">{preview.error}</div>
            </div>
          ) : preview.html ? (
            <div
              className="math-block-preview"
              dangerouslySetInnerHTML={{ __html: preview.html }}
            />
          ) : (
            <div className="math-block-placeholder">Preview appears here.</div>
          )}
        </div>
      </div>
    </NodeViewWrapper>
  )
}

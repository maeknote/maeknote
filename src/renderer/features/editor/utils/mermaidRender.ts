type MermaidApi = typeof import('mermaid').default
type MermaidTheme = 'default' | 'dark'

export type MermaidRenderResult = { svg: string | null; error: string | null }

// Fixed stack: mermaid measures text with this font, so the displayed font must match it
// instead of inheriting the monospace code block font.
export const MERMAID_FONT_FAMILY =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"

const CACHE_LIMIT = 100
const cache = new Map<string, MermaidRenderResult>()

let mermaidPromise: Promise<MermaidApi> | null = null
let initializedTheme: MermaidTheme | null = null
let renderCounter = 0
let queue: Promise<unknown> = Promise.resolve()

function loadMermaid(): Promise<MermaidApi> {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid').then((mod) => mod.default)
    mermaidPromise.catch(() => {
      mermaidPromise = null
    })
  }
  return mermaidPromise
}

export function getMermaidTheme(): MermaidTheme {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'default'
}

export async function renderMermaid(
  code: string,
  theme: MermaidTheme
): Promise<MermaidRenderResult> {
  const source = code.trim()
  if (!source) return { svg: null, error: null }

  const key = `${theme}\n${source}`
  const cached = cache.get(key)
  if (cached) return cached

  // mermaid renders through shared DOM scratch nodes, so serialize renders.
  const task = queue.then(async (): Promise<MermaidRenderResult> => {
    try {
      const mermaid = await loadMermaid()
      if (initializedTheme !== theme) {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme,
          fontFamily: MERMAID_FONT_FAMILY
        })
        initializedTheme = theme
      }
      const { svg } = await mermaid.render(`maek-mermaid-${renderCounter++}`, source)
      return { svg, error: null }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Invalid Mermaid diagram'
      return { svg: null, error: message }
    }
  })
  queue = task.catch(() => undefined)

  const result = await task
  if (result.svg) {
    if (cache.size >= CACHE_LIMIT) {
      const oldest = cache.keys().next().value
      if (oldest !== undefined) cache.delete(oldest)
    }
    cache.set(key, result)
  }
  return result
}

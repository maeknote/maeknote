// A script added to every previewed HTML page: it reports back/forward state to the app and hands
// external links to it. Pages have no other way to reach the app window.

function htmlPreviewNavigationBridge(): string {
  return String.raw`
<script>
(() => {
  const messageType = 'maek-html-preview-nav-state'
  const commandType = 'maek-html-preview-nav'
  const storageKey = '__maek_html_preview_navigation__'

  function readState() {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(storageKey) || 'null')
      if (parsed && Array.isArray(parsed.entries) && Number.isInteger(parsed.index)) {
        return parsed
      }
    } catch {
      return null
    }
    return null
  }

  function writeState(state) {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(state))
    } catch {
      return undefined
    }
  }

  function normalizeState() {
    const href = window.location.href
    const previous = readState()
    if (!previous) {
      const state = { entries: [href], index: 0 }
      writeState(state)
      return state
    }

    const entries = previous.entries.filter((entry) => typeof entry === 'string')
    let index = Math.min(Math.max(previous.index, 0), Math.max(entries.length - 1, 0))

    if (entries[index] === href) {
      const state = { entries, index }
      writeState(state)
      return state
    }

    if (entries[index + 1] === href) {
      index += 1
      const state = { entries, index }
      writeState(state)
      return state
    }

    const existingIndex = entries.lastIndexOf(href)
    if (existingIndex !== -1) {
      const state = { entries, index: existingIndex }
      writeState(state)
      return state
    }

    const nextEntries = entries.slice(0, index + 1)
    nextEntries.push(href)
    const state = { entries: nextEntries, index: nextEntries.length - 1 }
    writeState(state)
    return state
  }

  function postState() {
    const state = normalizeState()
    window.parent.postMessage(
      {
        type: messageType,
        href: window.location.href,
        canGoBack: state.index > 0,
        canGoForward: state.index < state.entries.length - 1
      },
      '*'
    )
  }

  window.addEventListener('message', (event) => {
    if (!event.data || event.data.type !== commandType) return
    const state = normalizeState()
    if (event.data.direction === 'back' && state.index > 0) {
      history.back()
    } else if (event.data.direction === 'forward' && state.index < state.entries.length - 1) {
      history.forward()
    }
  })

  function isExternalUrl(value) {
    try {
      const protocol = new URL(value, window.location.href).protocol
      return protocol === 'http:' || protocol === 'https:' || protocol === 'mailto:' || protocol === 'tel:'
    } catch {
      return false
    }
  }

  function openExternal(value) {
    const url = new URL(value, window.location.href).href
    window.parent.postMessage({ type: 'maek-html-preview-open-external', url }, '*')
  }

  document.addEventListener(
    'click',
    (event) => {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (!link) return
      const href = link.getAttribute('href')
      if (!href || !isExternalUrl(href)) return
      event.preventDefault()
      openExternal(href)
    },
    true
  )

  const originalOpen = window.open.bind(window)
  window.open = (url, target, features) => {
    if (url && isExternalUrl(url)) {
      openExternal(url)
      return null
    }
    return originalOpen(url, target, features)
  }

  window.addEventListener('popstate', () => window.setTimeout(postState, 0))
  window.addEventListener('pageshow', postState)
  document.addEventListener('click', () => window.setTimeout(postState, 0), true)
  postState()
})()
</script>`
}

export function injectHtmlPreviewNavigationBridge(html: string): string {
  const bridge = htmlPreviewNavigationBridge()
  if (/<\/body\s*>/i.test(html)) {
    return html.replace(/<\/body\s*>/i, `${bridge}</body>`)
  }
  return `${html}${bridge}`
}

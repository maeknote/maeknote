export const APP_UI_SCHEME = 'maek-app'
export const APP_UI_URL = `${APP_UI_SCHEME}://ui/index.html`

/** Both origin components and the actual entry document must match. */
export function isAppDocument(value: string, expected = APP_UI_URL): boolean {
  try {
    const actual = new URL(value)
    const trusted = new URL(expected)
    return (
      actual.protocol === trusted.protocol &&
      actual.host === trusted.host &&
      !actual.username &&
      !actual.password &&
      actual.pathname === trusted.pathname &&
      actual.search === trusted.search
    )
  } catch {
    return false
  }
}

/**
 * Calculate the pixel position of the caret in a textarea
 * using a hidden mirror div technique.
 */
export function getCaretPosition(textarea: HTMLTextAreaElement): { x: number; y: number } | null {
  const { selectionStart } = textarea
  if (selectionStart == null) return null

  const mirror = document.createElement('div')
  const style = window.getComputedStyle(textarea)

  // Copy relevant styles to the mirror
  const props = [
    'fontFamily',
    'fontSize',
    'fontWeight',
    'fontStyle',
    'letterSpacing',
    'textTransform',
    'wordSpacing',
    'textIndent',
    'whiteSpace',
    'wordWrap',
    'overflowWrap',
    'lineHeight',
    'padding',
    'paddingTop',
    'paddingRight',
    'paddingBottom',
    'paddingLeft',
    'border',
    'borderWidth',
    'boxSizing'
  ] as const

  mirror.style.position = 'absolute'
  mirror.style.top = '-9999px'
  mirror.style.left = '-9999px'
  mirror.style.visibility = 'hidden'
  mirror.style.overflow = 'hidden'
  mirror.style.width = `${textarea.offsetWidth}px`

  for (const prop of props) {
    const cssKey = prop.replace(/([A-Z])/g, '-$1').toLowerCase()
    mirror.style.setProperty(cssKey, style.getPropertyValue(cssKey))
  }

  // Text before cursor
  const textBeforeCursor = textarea.value.substring(0, selectionStart)
  const textNode = document.createTextNode(textBeforeCursor)
  mirror.appendChild(textNode)

  // Marker span at cursor position
  const marker = document.createElement('span')
  marker.textContent = '|'
  mirror.appendChild(marker)

  document.body.appendChild(mirror)

  const textareaRect = textarea.getBoundingClientRect()
  const markerRect = marker.getBoundingClientRect()
  const mirrorRect = mirror.getBoundingClientRect()

  const x = textareaRect.left + (markerRect.left - mirrorRect.left) - textarea.scrollLeft
  const y = textareaRect.top + (markerRect.top - mirrorRect.top) - textarea.scrollTop

  document.body.removeChild(mirror)

  return { x, y }
}

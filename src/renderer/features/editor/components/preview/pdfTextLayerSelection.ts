// SPDX-License-Identifier: Apache-2.0
// Ported from TextLayerBuilder in PDF.js (https://github.com/mozilla/pdf.js),
// Copyright Mozilla Foundation, and modified for Maek Note.

import { normalizeUnicode } from 'pdfjs-dist'

/**
 * Text selection support for PDF text layers, ported from the PDF.js viewer's
 * TextLayerBuilder. The low-level `TextLayer` only places transparent spans;
 * without this, dragging across the gaps between spans makes the browser jump
 * the selection to the end of the page or whole lines.
 *
 * Each layer gets an `endOfContent` element. While a selection is in progress
 * the layer has the `selecting` class (the element then covers the layer) and
 * the element is moved right after the selection's moving end, so the gaps
 * resolve to the nearest text instead of the end of the page.
 */

const TEXT_LAYER_SELECTOR = '.maek-pdf-text-layer'
const HIGHLIGHT_CLASS = 'maek-pdf-highlight'

const layers = new Map<HTMLElement, HTMLElement>()
let listenersAbort: AbortController | null = null

function reset(end: HTMLElement, layer: HTMLElement): void {
  layer.append(end)
  end.style.width = ''
  end.style.height = ''
  end.style.userSelect = ''
  layer.classList.remove('selecting')
}

function enableGlobalListeners(): void {
  if (listenersAbort) return
  listenersAbort = new AbortController()
  const { signal } = listenersAbort
  let isPointerDown = false
  let previousRange: Range | null = null

  document.addEventListener(
    'pointerdown',
    () => {
      isPointerDown = true
    },
    { signal }
  )
  document.addEventListener(
    'pointerup',
    () => {
      isPointerDown = false
      layers.forEach(reset)
    },
    { signal }
  )
  window.addEventListener(
    'blur',
    () => {
      isPointerDown = false
      layers.forEach(reset)
    },
    { signal }
  )
  document.addEventListener(
    'keyup',
    () => {
      if (!isPointerDown) layers.forEach(reset)
    },
    { signal }
  )
  document.addEventListener(
    'selectionchange',
    () => {
      const selection = document.getSelection()
      if (!selection || selection.rangeCount === 0) {
        layers.forEach(reset)
        return
      }

      const activeLayers = new Set<HTMLElement>()
      for (let index = 0; index < selection.rangeCount; index += 1) {
        const range = selection.getRangeAt(index)
        for (const layer of layers.keys()) {
          if (!activeLayers.has(layer) && range.intersectsNode(layer)) activeLayers.add(layer)
        }
      }
      for (const [layer, end] of layers) {
        if (activeLayers.has(layer)) layer.classList.add('selecting')
        else reset(end, layer)
      }
      if (activeLayers.size === 0) {
        previousRange = null
        return
      }

      // Put endOfContent right after the moving end of the selection.
      const range = selection.getRangeAt(0)
      const modifyStart =
        previousRange !== null &&
        (range.compareBoundaryPoints(Range.END_TO_END, previousRange) === 0 ||
          range.compareBoundaryPoints(Range.START_TO_END, previousRange) === 0)
      let anchor: Node | null = modifyStart ? range.startContainer : range.endContainer
      if (anchor.nodeType === Node.TEXT_NODE) anchor = anchor.parentNode
      if (anchor instanceof Element && anchor.classList.contains(HIGHLIGHT_CLASS)) {
        anchor = anchor.parentNode
      }
      if (!modifyStart && range.endOffset === 0) {
        do {
          while (anchor && !anchor.previousSibling) anchor = anchor.parentNode
          anchor = anchor?.previousSibling ?? null
        } while (anchor && !anchor.childNodes.length)
      }
      const parentLayer = anchor?.parentElement?.closest<HTMLElement>(TEXT_LAYER_SELECTOR)
      const end = parentLayer ? layers.get(parentLayer) : undefined
      if (anchor && parentLayer && end && anchor.parentElement) {
        end.style.width = parentLayer.style.width
        end.style.height = parentLayer.style.height
        end.style.userSelect = 'text'
        anchor.parentElement.insertBefore(end, modifyStart ? anchor : anchor.nextSibling)
      }
      previousRange = range.cloneRange()
    },
    { signal }
  )
}

/**
 * Register a text layer element. Returns its `endOfContent` element (append it
 * after the spans on every render) and a cleanup function.
 */
export function bindTextLayerSelection(layer: HTMLElement): {
  end: HTMLElement
  unbind: () => void
} {
  const end = document.createElement('div')
  end.className = 'endOfContent'

  const onMouseDown = (): void => {
    layer.classList.add('selecting')
  }
  // Copy normalized text (ligatures, compatibility characters) like PDF.js.
  const onCopy = (event: ClipboardEvent): void => {
    const text = document.getSelection()?.toString() ?? ''
    event.clipboardData?.setData('text/plain', normalizeUnicode(text).replace(/\0/g, ''))
    event.preventDefault()
    event.stopPropagation()
  }
  layer.addEventListener('mousedown', onMouseDown)
  layer.addEventListener('copy', onCopy)
  layers.set(layer, end)
  enableGlobalListeners()

  return {
    end,
    unbind: () => {
      layer.removeEventListener('mousedown', onMouseDown)
      layer.removeEventListener('copy', onCopy)
      layers.delete(layer)
      if (layers.size === 0) {
        listenersAbort?.abort()
        listenersAbort = null
      }
    }
  }
}

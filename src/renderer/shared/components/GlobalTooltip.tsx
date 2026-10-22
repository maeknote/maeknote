import { useEffect, useRef, useState, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom'

type ActiveTooltip = {
  anchor: HTMLElement
  label: string
}

type TooltipPosition = { x: number; y: number }

/**
 * Resolve the tooltip anchor for an event target.
 *
 * - `data-tooltip` on any element: explicit label, shown even when disabled.
 * - `data-hover-hint` on a button: explicit label for buttons that are not icon-only.
 * - Icon-only buttons (only SVG children) with `aria-label`: the label becomes the hint.
 *
 * Buttons with a native `title` are skipped so the OS tooltip is never duplicated.
 * `data-no-tooltip` opts an element out entirely. `data-tooltip-placement="top"`
 * prefers placing the hint above the anchor (default is below).
 */
function getTooltipTarget(target: EventTarget | null): ActiveTooltip | null {
  if (!(target instanceof Element)) return null
  const anchor = target.closest<HTMLElement>('[data-tooltip], button')
  if (!anchor || anchor.hasAttribute('data-no-tooltip')) return null
  return readTooltip(anchor)
}

function readTooltip(anchor: HTMLElement): ActiveTooltip | null {
  const explicit = anchor.dataset.tooltip
  if (explicit) return { anchor, label: explicit }
  if (!(anchor instanceof HTMLButtonElement) || anchor.disabled) return null
  if (anchor.hasAttribute('title')) return null
  if (hasLegacyInlineTooltip(anchor)) return null

  const hint = anchor.dataset.hoverHint
  if (hint) return { anchor, label: hint }

  const label = anchor.getAttribute('aria-label')
  const iconOnly =
    anchor.children.length > 0 &&
    [...anchor.children].every((child) => child instanceof SVGSVGElement) &&
    !anchor.textContent?.trim()
  return label && iconOnly ? { anchor, label } : null
}

/**
 * Database views still render a hover `<span>` next to some icon buttons.
 * Skip those buttons so the hint is not shown twice until they migrate.
 */
function hasLegacyInlineTooltip(anchor: HTMLElement): boolean {
  const sibling = anchor.nextElementSibling
  return (
    sibling instanceof HTMLSpanElement &&
    sibling.classList.contains('pointer-events-none') &&
    sibling.classList.contains('absolute')
  )
}

function leavesAnchor(anchor: HTMLElement, related: EventTarget | null): boolean {
  return !(related instanceof Node && anchor.contains(related))
}

/**
 * One portal-based hint layer for icon-only actions and `data-tooltip` elements.
 * Unlike CSS pseudo-element tooltips it is never clipped by a panel's overflow,
 * and Floating UI flips/shifts it to stay inside the window.
 */
export function GlobalTooltip(): ReactElement | null {
  const [active, setActive] = useState<ActiveTooltip | null>(null)
  const [position, setPosition] = useState<TooltipPosition | null>(null)
  const tooltipRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const hideFor = (anchor: HTMLElement): void => {
      setActive((open) => (open?.anchor === anchor ? null : open))
    }

    const onPointerOver = (event: PointerEvent): void => {
      const next = getTooltipTarget(event.target)
      if (next) setActive(next)
    }
    const onPointerOut = (event: PointerEvent): void => {
      const current = getTooltipTarget(event.target)
      if (current && leavesAnchor(current.anchor, event.relatedTarget)) hideFor(current.anchor)
    }
    const onFocusIn = (event: FocusEvent): void => {
      const next = getTooltipTarget(event.target)
      // Only keyboard focus shows a hint; mouse clicks already produced a hover hint.
      if (next && next.anchor.matches(':focus-visible')) setActive(next)
    }
    const onFocusOut = (event: FocusEvent): void => {
      const current = getTooltipTarget(event.target)
      if (current && leavesAnchor(current.anchor, event.relatedTarget)) hideFor(current.anchor)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setActive(null)
    }
    const onPointerDown = (event: PointerEvent): void => {
      // Clicking elsewhere (e.g. opening a menu) dismisses the hint.
      setActive((open) =>
        open && !(event.target instanceof Node && open.anchor.contains(event.target)) ? null : open
      )
    }

    document.addEventListener('pointerover', onPointerOver)
    document.addEventListener('pointerout', onPointerOut)
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onFocusOut)
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      document.removeEventListener('pointerover', onPointerOver)
      document.removeEventListener('pointerout', onPointerOut)
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', onFocusOut)
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [])

  // Keep the label in sync with the anchor (e.g. "Copy" -> "Copied").
  useEffect(() => {
    if (!active) return
    const { anchor } = active
    const observer = new MutationObserver(() => {
      const next = readTooltip(anchor)
      setActive((open) => {
        if (open?.anchor !== anchor) return open
        if (!next) return null
        return next.label === open.label ? open : next
      })
    })
    observer.observe(anchor, {
      attributes: true,
      attributeFilter: ['data-tooltip', 'data-hover-hint', 'aria-label', 'title', 'disabled']
    })
    return () => observer.disconnect()
  }, [active])

  const anchor = active?.anchor ?? null
  useEffect(() => {
    const floating = tooltipRef.current
    if (!anchor || !floating) {
      setPosition(null)
      return
    }
    return autoUpdate(anchor, floating, () => {
      if (!anchor.isConnected) {
        setActive(null)
        return
      }
      void computePosition(anchor, floating, {
        strategy: 'fixed',
        placement: anchor.dataset.tooltipPlacement === 'top' ? 'top' : 'bottom',
        middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })]
      }).then(({ x, y }) => setPosition({ x, y }))
    })
  }, [anchor])

  if (!active) return null
  return createPortal(
    <div
      ref={tooltipRef}
      role="tooltip"
      className="global-tooltip"
      style={{
        left: position?.x ?? 0,
        top: position?.y ?? 0,
        visibility: position ? 'visible' : 'hidden'
      }}
    >
      {active.label}
    </div>,
    document.body
  )
}

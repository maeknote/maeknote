/**
 * FloatingMenu Component
 *
 * A reusable floating menu with Liquid Glass styling, portal rendering,
 * and automatic viewport boundary adjustment.
 *
 * Consolidates shared patterns from:
 * - NewNoteMenu, ExplorerContextMenu, ModelMenu, HistoryPopover, TableContextMenu
 */

import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@renderer/lib/utils'
import { useDismissible } from '../hooks'

export interface FloatingMenuPosition {
  x: number
  y: number
}

export interface FloatingMenuProps {
  /** Whether the menu is visible */
  isOpen: boolean
  /** Position coordinates (x, y) or anchor element ref */
  position: FloatingMenuPosition | null
  /** Callback when menu should close */
  onClose: () => void
  /** Menu content */
  children: ReactNode
  /** Additional CSS classes */
  className?: string
  /** Anchor element ref (excluded from outside click detection) */
  anchorRef?: RefObject<HTMLElement | null>
  /** Minimum width (default: 180px) */
  minWidth?: number
  /** Offset from position (default: 4px) */
  offset?: number
  /** Preferred placement direction */
  placement?: 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end'
}

/**
 * FloatingMenu - Portal-based menu with Liquid Glass styling
 *
 * @example
 * ```tsx
 * <FloatingMenu
 *   isOpen={isMenuOpen}
 *   position={{ x: rect.left, y: rect.bottom }}
 *   onClose={() => setIsMenuOpen(false)}
 *   anchorRef={buttonRef}
 * >
 *   <MenuItem onClick={handleAction} icon={<Icon />} label="Action" />
 * </FloatingMenu>
 * ```
 */
export function FloatingMenu({
  isOpen,
  position,
  onClose,
  children,
  className,
  anchorRef,
  minWidth = 180,
  offset = 4,
  // placement is reserved for future enhancement
}: FloatingMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)
  const [adjustedPosition, setAdjustedPosition] = useState<FloatingMenuPosition | null>(null)

  // Build refs array for dismissible hook
  const refs = anchorRef ? [menuRef, anchorRef] : [menuRef]

  // Use shared dismissible logic
  useDismissible({
    isOpen,
    onClose,
    refs,
  })

  // Calculate adjusted position based on viewport boundaries
  useEffect(() => {
    if (!isOpen || !position) {
      setAdjustedPosition(null)
      return
    }

    // Set initial position
    setAdjustedPosition(position)

    // Adjust after render to account for menu dimensions
    requestAnimationFrame(() => {
      if (!menuRef.current) return

      const rect = menuRef.current.getBoundingClientRect()
      const viewportWidth = window.innerWidth
      const viewportHeight = window.innerHeight
      const padding = 8 // Viewport edge padding

      let adjustedX = position.x
      let adjustedY = position.y + offset

      // Handle horizontal overflow
      if (adjustedX + rect.width > viewportWidth - padding) {
        // Try placing to the left of anchor point
        adjustedX = Math.max(padding, position.x - rect.width)
      }
      if (adjustedX < padding) {
        adjustedX = padding
      }

      // Handle vertical overflow
      if (adjustedY + rect.height > viewportHeight - padding) {
        // Try placing above anchor point
        adjustedY = Math.max(padding, position.y - rect.height - offset)
      }

      setAdjustedPosition({ x: adjustedX, y: adjustedY })
    })
  }, [isOpen, position, offset])

  if (!isOpen || !adjustedPosition) return null

  const menu = (
    <div
      ref={menuRef}
      className={cn(
        // Base positioning
        'fixed z-50',
        // Glass styling from effects.css
        'glass-surface',
        // Menu container from effects.css
        'menu-container',
        // Animation
        'animate-menu-in',
        className
      )}
      style={{
        left: adjustedPosition.x,
        top: adjustedPosition.y,
        minWidth,
      }}
      role="menu"
    >
      {children}
    </div>
  )

  return createPortal(menu, document.body)
}

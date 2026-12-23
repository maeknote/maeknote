/**
 * Shared Components - Public API
 *
 * Usage:
 *   import { Button, Header, FloatingMenu, MenuItem } from '@renderer/shared/components'
 */

// UI Components
export { Button, type ButtonProps } from './Button'
export { PanelIcon } from './PanelIcon'
export { FileNameLabel } from './FileNameLabel'

// Menu Components
export { FloatingMenu, type FloatingMenuPosition } from './FloatingMenu'
export { MenuItem, MenuSeparator } from './MenuItem'

// Layout Components
export { ResizablePanelGroup, ResizablePanel, ResizableHandle } from './Resizable'
export { SidePanelResizer } from './SidePanelResizer'

// Toast System
export { ToastProvider, useToast, ToastContainer } from './Toast'

// Overlays
export { GlobalTooltip } from './GlobalTooltip'
export { ConfirmDialog } from './ConfirmDialog'

// Error isolation
export { ViewErrorBoundary } from './ViewErrorBoundary'
export { ViewErrorFallback } from './ViewErrorFallback'

// Hooks (re-exported for convenience)
export { useDismissible } from '../hooks'

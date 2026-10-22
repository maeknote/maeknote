/**
 * Shared Components - Public API
 *
 * Usage:
 *   import { Button, Header, FloatingMenu, MenuItem } from '@renderer/shared/components'
 */

// UI Components
export { Button, buttonVariants, type ButtonProps } from './Button'
export { PanelIcon } from './PanelIcon'
export { AiProviderLogo } from './AiProviderLogo'
export { FileNameLabel } from './FileNameLabel'

// Menu Components
export { FloatingMenu, type FloatingMenuProps, type FloatingMenuPosition } from './FloatingMenu'
export { MenuItem, MenuSeparator, type MenuItemProps } from './MenuItem'

// Layout Components
export { ResizablePanelGroup, ResizablePanel, ResizableHandle } from './Resizable'
export { SidePanelResizer } from './SidePanelResizer'

// Toast System
export { ToastProvider, useToast, ToastContainer, type Toast, type ToastAction } from './Toast'

// Overlays
export { GlobalTooltip } from './GlobalTooltip'
export { ConfirmDialog, type ConfirmDialogProps } from './ConfirmDialog'

// Hooks (re-exported for convenience)
export { useDismissible } from '../hooks'

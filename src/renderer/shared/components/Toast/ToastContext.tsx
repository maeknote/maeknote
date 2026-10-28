// Toast Context - Global toast notification state management

import { createContext, useContext, useState, useCallback, type ReactNode } from 'react'

export interface ToastAction {
  label: string
  onClick: () => void
}

export interface Toast {
  id: string
  message: string
  type: 'success' | 'error' | 'info'
  action?: ToastAction
  description?: string
  loading?: boolean
  dismissible?: boolean
  onDismiss?: () => void
}

interface ToastContextValue {
  toasts: Toast[]
  showToast: (message: string, type: Toast['type'], action?: ToastAction) => void
  /** A persistent notification owned by its caller; update by id and dismiss on completion. */
  upsertToast: (toast: Toast) => void
  dismissToast: (id: string) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

let toastId = 0

interface ToastProviderProps {
  children: ReactNode
}

export function ToastProvider({ children }: ToastProviderProps) {
  const [toasts, setToasts] = useState<Toast[]>([])

  const showToast = useCallback((message: string, type: Toast['type'], action?: ToastAction) => {
    const id = `toast-${++toastId}`
    const newToast: Toast = { id, message, type, action }

    setToasts((prev) => [...prev, newToast])

    // Auto-dismiss (longer for toasts with actions)
    const duration = action ? 8000 : 3000
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, duration)
  }, [])

  const upsertToast = useCallback((toast: Toast) => {
    setToasts((prev) => {
      const existing = prev.findIndex((item) => item.id === toast.id)
      if (existing === -1) return [...prev, toast]
      return prev.map((item, index) => (index === existing ? toast : item))
    })
  }, [])

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  return (
    <ToastContext.Provider value={{ toasts, showToast, upsertToast, dismissToast }}>
      {children}
    </ToastContext.Provider>
  )
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext)
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider')
  }
  return context
}

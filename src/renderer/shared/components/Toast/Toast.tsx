// Toast Component - Individual toast notification display

import { Loader2, X } from 'lucide-react'
import { useToast } from './ToastContext'

const typeStyles = {
  success: 'bg-green-500 text-white',
  error: 'bg-red-500 text-white',
  info: 'bg-neutral-700 text-white'
}

export function ToastContainer() {
  const { toasts, dismissToast } = useToast()

  if (toasts.length === 0) return null

  return (
    <div className="pointer-events-auto fixed bottom-4 right-4 z-[100] flex flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.type === 'error' ? 'alert' : 'status'}
          aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
          aria-atomic="true"
          className={`
            flex items-center gap-2 px-4 py-3 rounded-lg shadow-lg
            min-w-[200px] max-w-[400px]
            animate-in slide-in-from-right-5 fade-in duration-200
            ${typeStyles[toast.type]}
          `}
        >
          {toast.loading && (
            <Loader2 className="h-4 w-4 shrink-0 motion-safe:animate-spin" aria-hidden />
          )}
          <div className="min-w-0 flex-1">
            <p className="break-words text-sm font-medium">{toast.message}</p>
            {toast.description && (
              <p className="mt-0.5 break-words text-xs text-white/80">{toast.description}</p>
            )}
          </div>
          {toast.action && (
            <button
              onClick={() => {
                toast.action!.onClick()
                dismissToast(toast.id)
              }}
              className="px-2 py-1 text-xs font-semibold bg-white/20 hover:bg-white/30 rounded transition-colors"
            >
              {toast.action.label}
            </button>
          )}
          {toast.dismissible !== false && (
            <button
              onClick={() => {
                dismissToast(toast.id)
                toast.onDismiss?.()
              }}
              className="p-1 hover:bg-white/20 rounded transition-colors"
              aria-label="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

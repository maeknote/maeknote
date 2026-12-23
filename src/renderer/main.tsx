import './shared/design/css/index.css'
import './App.css'
import './polyfills/mapUpsert'

import { StrictMode, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { BRAND } from '@shared/brand'
import App from './app/App'
import { ViewErrorBoundary } from './shared/components'
import { installGlobalDiagnostics } from './shared/diagnostics/diagnostics'

installGlobalDiagnostics()

document.addEventListener('dragover', (e) => e.preventDefault())
document.addEventListener('drop', (e) => e.preventDefault())

function RootFallback(): ReactElement {
  return (
    <div
      role="alert"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        height: '100vh',
        fontFamily: 'system-ui, sans-serif',
        color: '#555',
        textAlign: 'center',
        padding: 24
      }}
    >
      <p>{BRAND.name} ran into an unexpected error.</p>
      <p style={{ fontSize: 13 }}>Saved work is on disk. Unsaved edits may be lost on reload.</p>
      <button
        type="button"
        onClick={() => {
          location.reload()
        }}
        style={{
          padding: '6px 14px',
          borderRadius: 6,
          border: '1px solid #ccc',
          background: 'transparent',
          cursor: 'pointer'
        }}
      >
        Reload {BRAND.name}
      </button>
    </div>
  )
}

const root = createRoot(document.getElementById('root')!)
if (import.meta.env.DEV && new URLSearchParams(location.search).has('design-studio')) {
  void import('./features/design-studio').then(({ DesignStudio }) =>
    root.render(
      <StrictMode>
        <DesignStudio />
      </StrictMode>
    )
  )
} else {
  root.render(
    <StrictMode>
      <ViewErrorBoundary resetKey="app-root" viewLabel="app-root" fallback={() => <RootFallback />}>
        <App />
      </ViewErrorBoundary>
    </StrictMode>
  )
}

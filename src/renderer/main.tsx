import './shared/design/css/index.css'
import './App.css'
import './polyfills/mapUpsert'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './app/App'

document.addEventListener('dragover', (e) => e.preventDefault())
document.addEventListener('drop', (e) => e.preventDefault())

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
      <App />
    </StrictMode>
  )
}

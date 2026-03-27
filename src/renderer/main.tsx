import './shared/design/css/index.css'
import './App.css'
import './polyfills/mapUpsert'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './app/App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import '@fontsource-variable/inter'
import './styles.css'
import { applyTheme, getTheme } from './lib/theme'
import { startSync } from './lib/sync'
import App from './App'

applyTheme(getTheme())
registerSW({ immediate: true })
startSync()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

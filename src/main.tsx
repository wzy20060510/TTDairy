import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './styles.css'
import { initTheme } from './lib/theme'
import { startSync } from './lib/sync'
import { initNative } from './lib/native'
import { startProfile } from './lib/profile'
import { startSocial } from './lib/social'
import { startUpdates } from './lib/updates'
import App from './App'

initTheme()
startSync()
startProfile()
startSocial()
initNative()
void startUpdates()

// 不允许双指缩放：iOS 会忽略 viewport 里的 user-scalable=no，只能在手势上拦
const stop = (e: Event) => e.preventDefault()
document.addEventListener('gesturestart', stop)
document.addEventListener('gesturechange', stop)
document.addEventListener(
  'touchmove',
  (e) => {
    if (e.touches.length > 1) e.preventDefault()
  },
  { passive: false },
)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

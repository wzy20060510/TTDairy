import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import '@fontsource-variable/inter'
import './styles.css'
import { initTheme } from './lib/theme'
import { startSync } from './lib/sync'
import { initNative, isNative } from './lib/native'
import { startProfile } from './lib/profile'
import { startSocial } from './lib/social'
import App from './App'

initTheme()
if (!isNative) registerSW({ immediate: true })
startSync()
startProfile()
startSocial()
initNative()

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

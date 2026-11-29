import { syncStatusBar } from './native'

export type ThemePref = 'system' | 'light' | 'dark'

const KEY = 'ttd-theme'

export function getTheme(): ThemePref {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'light' || v === 'dark') return v
  } catch {
    /* 隐私模式下可能读不到 */
  }
  return 'system'
}

export function applyTheme(t: ThemePref) {
  const root = document.documentElement
  if (t === 'system') delete root.dataset.theme
  else root.dataset.theme = t
  syncStatusBar()
}

export function setTheme(t: ThemePref) {
  try {
    if (t === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, t)
  } catch {
    /* ignore */
  }
  applyTheme(t)
}

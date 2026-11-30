import { syncStatusBar } from './native'

/* ---------- 浅色 / 深色：按设备记 ---------- */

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
  syncChrome()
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

/* ---------- 配色：跟着账号走，本机缓存一份好在启动时立刻生效 ---------- */

export type Palette = 'su' | 'warm' | 'mist' | 'matcha' | 'sakura'

/** 色块预览用：浅色版的背景和主题色 */
export const PALETTES: { value: Palette; label: string; bg: string; accent: string }[] = [
  { value: 'su', label: '素白', bg: '#ffffff', accent: '#111111' },
  { value: 'warm', label: '暖米', bg: '#f8f4ed', accent: '#8a5a3b' },
  { value: 'mist', label: '雾蓝', bg: '#f5f8fb', accent: '#3b6894' },
  { value: 'matcha', label: '抹茶', bg: '#f6f8f2', accent: '#52733d' },
  { value: 'sakura', label: '樱粉', bg: '#fcf6f7', accent: '#b04a6c' },
]

const PKEY = 'ttd-palette'
export const isPalette = (v: unknown): v is Palette => PALETTES.some((p) => p.value === v)

export function getPalette(): Palette {
  try {
    const v = localStorage.getItem(PKEY)
    if (isPalette(v)) return v
  } catch {
    /* ignore */
  }
  return 'su'
}

const psubs = new Set<() => void>()
export const onPaletteChange = (f: () => void) => {
  psubs.add(f)
  return () => {
    psubs.delete(f)
  }
}

/** 只改本机（登录后从云端读到账号的配色时也用这个） */
export function applyPalette(p: Palette) {
  const root = document.documentElement
  if (p === 'su') delete root.dataset.palette
  else root.dataset.palette = p
  try {
    if (p === 'su') localStorage.removeItem(PKEY)
    else localStorage.setItem(PKEY, p)
  } catch {
    /* ignore */
  }
  syncChrome()
  psubs.forEach((f) => f())
}

/* ---------- 浏览器地址栏、手机状态栏跟着背景色 ---------- */

function syncChrome() {
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()
  if (bg) {
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
      m.content = bg
      m.removeAttribute('media')
    })
  }
  syncStatusBar(bg)
}

export function initTheme() {
  const root = document.documentElement
  const p = getPalette()
  if (p !== 'su') root.dataset.palette = p
  applyTheme(getTheme())
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncChrome)
}

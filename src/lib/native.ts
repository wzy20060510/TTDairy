import { Capacitor } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'
import { startReminders } from './reminders'

/** 是否运行在安装包（安卓 / 鸿蒙）里，而不是浏览器 */
export const isNative = Capacitor.isNativePlatform()

const isDark = () => {
  const t = document.documentElement.dataset.theme
  if (t === 'dark') return true
  if (t === 'light') return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

/** 状态栏跟着浅色 / 深色走：浅色白底黑字，深色黑底白字 */
export function syncStatusBar() {
  if (!isNative) return
  const dark = isDark()
  StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {})
  StatusBar.setBackgroundColor({ color: dark ? '#0a0a0a' : '#ffffff' }).catch(() => {})
}

export function initNative() {
  if (!isNative) return
  syncStatusBar()
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncStatusBar)
  startReminders()
}

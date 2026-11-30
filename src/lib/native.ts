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

/** 状态栏跟着配色走：背景用页面背景色，浅色时黑字，深色时白字 */
export function syncStatusBar(bg?: string) {
  if (!isNative) return
  const dark = isDark()
  StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {})
  StatusBar.setBackgroundColor({ color: bg || (dark ? '#0a0a0a' : '#ffffff') }).catch(() => {})
}

export function initNative() {
  if (!isNative) return
  startReminders()
}

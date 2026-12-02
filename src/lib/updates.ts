import { useSyncExternalStore } from 'react'
import { CapacitorUpdater } from '@capgo/capacitor-updater'
import { registerSW } from 'virtual:pwa-register'
import { anySheetOpen, sheetsClosed } from '../components/ui'
import { RELEASES, SITE, cmpVer, type Release, type UpdateInfo } from './changelog'
import { isNative } from './native'

/* ======================================================================
 * 更新
 * - 网页版：Service Worker 在后台下好新版本，等页面切到后台（或下次打开）时刷新换上
 * - 安装包：读网站上的 updates.json，有新版本就下载网页包（热更新），切到后台 / 下次打开生效；
 *   如果新版本要求更新的安装包（改了原生部分），就提示下载新安装包
 * - 新版本启动后 10 秒内没报“正常”，插件自动退回上一个版本
 * ==================================================================== */

export type UpdateStatus =
  | 'idle' // 还没检查
  | 'checking'
  | 'latest' // 已是最新
  | 'downloading' // 发现新版本，后台下载中
  | 'ready' // 新版本下好了，等时机换上
  | 'needApk' // 要下载新安装包
  | 'error'

export interface UpdateState {
  status: UpdateStatus
  remote: UpdateInfo | null
  error: string | null
  seen: string | null // 看过的最新公告版本
  native: string | null // 安装包（原生部分）版本，网页版为 null
}

const SEEN = 'ttd-updates-seen'
const CACHE = 'ttd-updates-cache'
const ls = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v)
    } catch {
      /* ignore */
    }
  },
}

const cached = (() => {
  try {
    return JSON.parse(ls.get(CACHE) ?? 'null') as UpdateInfo | null
  } catch {
    return null
  }
})()

let st: UpdateState = { status: 'idle', remote: cached, error: null, seen: ls.get(SEEN), native: null }
const subs = new Set<() => void>()
const set = (p: Partial<UpdateState>) => {
  st = { ...st, ...p }
  subs.forEach((f) => f())
}

export function useUpdates() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => st,
  )
}

/** 网站上有没有比正在用的更新的版本 */
export const hasNewVersion = (s: UpdateState) => !!s.remote && cmpVer(s.remote.version, __APP_VERSION__) > 0

/** 所有公告：远端的 + 本机自带的，按版本去重，新的在前 */
export function allReleases(s: UpdateState): Release[] {
  const m = new Map<string, Release>()
  for (const r of [...(s.remote?.releases ?? []), ...RELEASES]) if (!m.has(r.version)) m.set(r.version, r)
  return [...m.values()].sort((a, b) => (a.summary ? 1 : b.summary ? -1 : cmpVer(b.version, a.version)))
}

const newestNote = (s: UpdateState) => allReleases(s).find((r) => !r.summary)?.version ?? null

/** 有没打开看过的公告 */
export const hasUnread = (s: UpdateState) => {
  const v = newestNote(s)
  return !!v && (!s.seen || cmpVer(v, s.seen) > 0)
}

/** 打开「更新公告」时调用 */
export function markSeen() {
  const v = newestNote(st)
  if (v && v !== st.seen) {
    ls.set(SEEN, v)
    set({ seen: v })
  }
}

/* ---------------- 检查 ---------------- */

const base = () => (isNative ? SITE : new URL('./', window.location.href).href)

let lastCheck = 0
let checking: Promise<void> | null = null

export function checkUpdates(force = false) {
  if (checking) return checking
  // 自动检查最多半小时一次
  if (!force && Date.now() - lastCheck < 30 * 60000) return Promise.resolve()
  lastCheck = Date.now()
  checking = (async () => {
    if (force || st.status === 'idle' || st.status === 'error') set({ status: 'checking', error: null })
    try {
      const r = await fetch(base() + 'updates.json?t=' + Date.now(), { cache: 'no-store' })
      if (!r.ok) throw new Error('服务器返回 ' + r.status)
      const info = (await r.json()) as UpdateInfo
      ls.set(CACHE, JSON.stringify(info))
      set({ remote: info })
      if (cmpVer(info.version, __APP_VERSION__) <= 0) set({ status: 'latest', error: null })
      else if (isNative) await nativeUpdate(info)
      else {
        // 网页版：让 Service Worker 去拿新版本，拿到后会进入 ready
        if (st.status !== 'ready') set({ status: 'downloading', error: null })
        await swReg?.update().catch(() => {})
      }
    } catch (e) {
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false
      set({ status: 'error', error: offline ? '没有联网' : explain(e) })
      lastCheck = Date.now() - 25 * 60000 // 出错 5 分钟后再试
    } finally {
      checking = null
    }
  })()
  return checking
}

const explain = (e: unknown) => {
  const m = (e as Error)?.message ?? String(e)
  if (/failed to fetch|network|load failed|timeout/i.test(m)) return '网络不太好'
  if (e instanceof SyntaxError || /json/i.test(m)) return '读不到更新信息'
  return m
}

/* ---------------- 换上新版本 ---------------- */

/** 立即重启换上新版本 */
export async function applyNow() {
  if (st.status !== 'ready') return
  if (isNative) {
    if (readyBundle) await CapacitorUpdater.set({ id: readyBundle })
  } else await updateSW?.(true)
}

/* ---------------- 网页版 ---------------- */

let updateSW: ((reload?: boolean) => Promise<void>) | null = null
let swReg: ServiceWorkerRegistration | undefined
const startedAt = Date.now()

function startWeb() {
  updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      set({ status: 'ready', error: null })
      // 刚打开几秒就发现有下好的新版本：多半是上次没来得及换，直接换上
      if (Date.now() - startedAt < 5000 && !anySheetOpen()) void updateSW?.(true)
    },
    onRegisteredSW(_url, reg) {
      swReg = reg
    },
  })
  // 切到后台时换上（没有弹层开着才换，免得正在写的东西被刷新掉）
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && st.status === 'ready' && !anySheetOpen()) void updateSW?.(true)
  })
}

/* ---------------- 安装包 ---------------- */

let readyBundle: string | null = null

async function nativeUpdate(info: UpdateInfo) {
  if (cmpVer(st.native ?? '0', info.native) < 0) {
    set({ status: 'needApk', error: null })
    return
  }
  if (st.status === 'ready' && readyBundle) return
  set({ status: 'downloading', error: null })
  // 之前已经下好过同一版本就直接用
  const { bundles } = await CapacitorUpdater.list()
  let b = bundles.find((x) => x.version === info.version && x.status !== 'error')
  if (!b) b = await CapacitorUpdater.download({ url: SITE + info.bundle, version: info.version })
  readyBundle = b.id
  set({ status: 'ready' })
  // 设为“下一个版本”：切到后台或下次打开时生效。有弹层开着就等它关了再设
  const setNext = () => CapacitorUpdater.next({ id: b!.id }).catch(() => {})
  if (!anySheetOpen()) await setNext()
  else sheetsClosed.addEventListener('closed', () => void setNext(), { once: true })
}

async function startNative() {
  // 告诉插件这个版本能正常启动，否则 10 秒后会退回上一个版本
  await CapacitorUpdater.notifyAppReady().catch(() => {})
  try {
    const cur = await CapacitorUpdater.current()
    set({ native: cur.native })
  } catch {
    /* 拿不到就当最老的安装包，只会提示下新安装包 */
  }
}

/** 在 main.tsx 里调用一次 */
export async function startUpdates() {
  if (isNative) await startNative()
  else startWeb()
  // 打开后过几秒再检查，不和首屏、同步抢网络
  setTimeout(() => void checkUpdates(true), 4000)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void checkUpdates()
  })
}

import { useSyncExternalStore } from 'react'
import { clearAll, countLocal, countPending, db, localChange, remoteChange, TABLES, type Base, type TableName } from '../db'
import { uploadPendingImages } from './images'
import { clearProfile } from './profile'
import { dropLocalStarter, ensureAccountStarter, ensureLocalStarter } from './starter'
import { currentSession, explain, supabase } from './supabase'

/* ======================================================================
 * 同步规则
 * - 拉取：按服务器写入时间 synced_at 增量拉；云端版本更新（updated_at 更大）就覆盖本地
 * - 上传：本地 dirty = 1 的记录 upsert 上去；服务器触发器会丢弃比它旧的版本
 * - 先拉后推，冲突以“最后修改的为准”
 * ==================================================================== */

type Row = Record<string, unknown> & { id: string; updated_at: number; synced_at: string }

const baseToRow = (x: Base) => ({
  id: x.id,
  created_at: x.createdAt,
  updated_at: x.updatedAt,
  deleted: !!x.deleted,
})
const rowToBase = (r: Row) => ({
  id: r.id,
  createdAt: Number(r.created_at),
  updatedAt: Number(r.updated_at),
  deleted: (r.deleted ? 1 : 0) as 0 | 1,
  dirty: 0 as const,
})

/* eslint-disable @typescript-eslint/no-explicit-any */
const MAP: Record<TableName, { toRow: (x: any) => object; fromRow: (r: Row) => object }> = {
  events: {
    toRow: (e) => ({
      ...baseToRow(e),
      title: e.title,
      place: e.place,
      note: e.note,
      date: e.date,
      start_time: e.start,
      end_time: e.end,
      repeat: e.repeat,
      until: e.until,
      exdates: e.exdates ?? [],
      remind: e.remind,
    }),
    fromRow: (r) => ({
      ...rowToBase(r),
      title: r.title,
      place: r.place,
      note: r.note,
      date: r.date,
      start: r.start_time,
      end: r.end_time,
      repeat: r.repeat,
      until: r.until,
      exdates: r.exdates ?? [],
      remind: r.remind,
    }),
  },
  tasks: {
    toRow: (t) => ({ ...baseToRow(t), title: t.title, due: t.due, done: t.done, done_at: t.doneAt, remind_at: t.remindAt }),
    fromRow: (r) => ({
      ...rowToBase(r),
      title: r.title,
      due: r.due,
      done: !!r.done,
      doneAt: r.done_at == null ? null : Number(r.done_at),
      remindAt: r.remind_at,
    }),
  },
  sleeps: {
    toRow: (s) => ({ ...baseToRow(s), start_at: s.start, end_at: s.end }),
    fromRow: (r) => ({ ...rowToBase(r), start: Number(r.start_at), end: r.end_at == null ? null : Number(r.end_at) }),
  },
  notes: {
    toRow: (n) => ({ ...baseToRow(n), title: n.title, body: n.body, tags: n.tags ?? [], images: n.images ?? [], date: n.date }),
    fromRow: (r) => ({ ...rowToBase(r), title: r.title, body: r.body, tags: r.tags ?? [], images: r.images ?? [], date: Number(r.date) }),
  },
  focuses: {
    toRow: (f) => ({ ...baseToRow(f), start_at: f.start, end_at: f.end }),
    fromRow: (r) => ({ ...rowToBase(r), start: Number(r.start_at), end: r.end_at == null ? null : Number(r.end_at) }),
  },
  mutters: {
    toRow: (m) => ({
      ...baseToRow(m),
      text: m.text,
      urgent: m.urgent,
      important: m.important,
      source: m.source,
      done: m.done,
      done_at: m.doneAt,
      task_id: m.taskId,
    }),
    fromRow: (r) => ({
      ...rowToBase(r),
      text: r.text,
      urgent: !!r.urgent,
      important: !!r.important,
      source: r.source,
      done: !!r.done,
      doneAt: r.done_at == null ? null : Number(r.done_at),
      taskId: r.task_id ?? null,
    }),
  },
}

/** 0.3.0 新加的表：云端还没建好（没跑 SQL）时先跳过，不让整个同步失败 */
const NEW_TABLES: TableName[] = ['focuses', 'mutters']
const missingTable = (e: unknown) => {
  const x = e as { code?: string; message?: string }
  return x?.code === 'PGRST205' || x?.code === '42P01' || /could not find the table|does not exist/i.test(x?.message ?? '')
}
async function each(fn: (t: TableName) => Promise<void>) {
  for (const t of TABLES) {
    try {
      await fn(t)
    } catch (e) {
      if (NEW_TABLES.includes(t) && missingTable(e)) {
        console.warn(`云端还没有 ${t} 表，先跳过（在 Supabase 运行 schema.sql 的 0.3.0 段）`)
        continue
      }
      throw e
    }
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/* ---------------- 状态 ---------------- */

export interface SyncState {
  state: 'off' | 'idle' | 'syncing' | 'error' | 'offline'
  lastAt: number | null
  error: string | null
  pending: number
  /** 第一次登录且本机已有数据时，等用户选择合并还是丢弃 */
  askMerge: number | null
}

let st: SyncState = { state: 'off', lastAt: null, error: null, pending: 0, askMerge: null }
const subs = new Set<() => void>()
const set = (p: Partial<SyncState>) => {
  st = { ...st, ...p }
  subs.forEach((f) => f())
}

export function useSync() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => st,
  )
}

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
  del: (k: string) => {
    try {
      localStorage.removeItem(k)
    } catch {
      /* ignore */
    }
  },
}
const OWNER = 'ttd-owner' // 本机数据属于哪个账号
const cursorKey = (u: string, t: TableName) => `ttd-cursor-${u}-${t}`

/* ---------------- 拉取 ---------------- */

const PAGE = 500

async function pull(t: TableName, userId: string) {
  const sb = supabase!
  const saved = ls.get(cursorKey(userId, t))
  // 往回多拉 5 秒，防止同一时刻提交的写入被漏掉；重复的会被版本比较过滤掉
  let lastTs: string | null = saved ? new Date(new Date(saved).getTime() - 5000).toISOString() : null
  let lastId: string | null = null

  for (;;) {
    let q = sb.from(t).select('*').eq('user_id', userId).order('synced_at').order('id').limit(PAGE)
    if (lastTs && lastId) q = q.or(`synced_at.gt."${lastTs}",and(synced_at.eq."${lastTs}",id.gt.${lastId})`)
    else if (lastTs) q = q.gt('synced_at', lastTs)
    const { data, error } = await q
    if (error) throw error
    const rows = (data ?? []) as Row[]
    if (rows.length) await applyRemote(t, rows)
    if (rows.length) ls.set(cursorKey(userId, t), rows[rows.length - 1].synced_at)
    if (rows.length < PAGE) break
    lastTs = rows[rows.length - 1].synced_at
    lastId = rows[rows.length - 1].id
  }
}

async function applyRemote(t: TableName, rows: Row[]) {
  const table = db.table(t)
  await db.transaction('rw', table, async () => {
    const locals = (await table.bulkGet(rows.map((r) => r.id))) as (Base | undefined)[]
    const puts: object[] = []
    const clean: string[] = []
    rows.forEach((r, i) => {
      const local = locals[i]
      const ru = Number(r.updated_at)
      if (!local || ru > local.updatedAt) puts.push(MAP[t].fromRow(r))
      else if (ru === local.updatedAt && local.dirty) clean.push(local.id) // 同一版本，已经在云端了
    })
    if (puts.length) await table.bulkPut(puts)
    for (const id of clean) await table.update(id, { dirty: 0 })
  })
  remoteChange.dispatchEvent(new Event('change'))
}

/* ---------------- 上传 ---------------- */

async function push(t: TableName) {
  const sb = supabase!
  const table = db.table(t)
  const list = (await table.where('dirty').equals(1).toArray()) as Base[]
  for (let i = 0; i < list.length; i += 200) {
    const chunk = list.slice(i, i + 200)
    const { error } = await sb.from(t).upsert(chunk.map(MAP[t].toRow), { onConflict: 'id' })
    if (error) throw error
    // 上传期间又改过的不算干净，下次再传
    await db.transaction('rw', table, async () => {
      const cur = (await table.bulkGet(chunk.map((x) => x.id))) as (Base | undefined)[]
      for (let j = 0; j < chunk.length; j++) {
        if (cur[j] && cur[j]!.updatedAt === chunk[j].updatedAt) await table.update(chunk[j].id, { dirty: 0 })
      }
    })
  }
}

/* ---------------- 调度 ---------------- */

let running: Promise<void> | null = null
let again = false
let timer: ReturnType<typeof setTimeout> | undefined
let failures = 0 // 连续失败次数，用来拉长自动重试的间隔

let retryTimer: ReturnType<typeof setTimeout> | undefined

export function requestSync(delay = 0) {
  clearTimeout(retryTimer)
  clearTimeout(timer)
  timer = setTimeout(() => void syncNow(), delay)
}

async function refreshPending() {
  set({ pending: await countPending() })
}

export async function syncNow(): Promise<void> {
  const s = currentSession()
  if (!supabase || !s) {
    set({ state: 'off' })
    return
  }
  if (running) {
    again = true
    return running
  }
  const userId = s.user.id

  // 本机数据还没归属账号：空的直接认领；有数据就先问用户
  const owner = ls.get(OWNER)
  if (owner !== userId) {
    if (owner == null) await dropLocalStarter() // 没登录时加的入门内容不算“本机数据”
    const n = await countLocal()
    if (n > 0 && owner == null) {
      set({ askMerge: n, state: 'idle' })
      return
    }
    if (owner != null) await clearAll() // 上一个账号留下的数据，不能混进来
    ls.set(OWNER, userId)
  }

  running = (async () => {
    set({ state: 'syncing', error: null })
    try {
      await each((t) => pull(t, userId))
      await each((t) => push(t))
      await uploadPendingImages(userId)
      set({ state: 'idle', lastAt: Date.now() })
      failures = 0
      // 完整拉取过一次之后才加入门内容，免得把别的设备上删掉的又加回来
      await ensureAccountStarter(userId)
    } catch (e) {
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false
      set({ state: offline ? 'offline' : 'error', error: offline ? null : explain(e) })
      // 出错后自己重试：10 秒、30 秒、1 分钟……最长 5 分钟；没网就等联网事件
      if (!offline) {
        failures++
        retryTimer = setTimeout(() => requestSync(0), Math.min(300, [10, 30, 60, 120][failures - 1] ?? 300) * 1000)
      }
    } finally {
      running = null
      await refreshPending()
      if (again) {
        again = false
        requestSync(300)
      }
    }
  })()
  return running
}

/** 第一次登录时的选择 */
export async function resolveMerge(choice: 'merge' | 'discard') {
  const s = currentSession()
  if (!s) return
  if (choice === 'discard') await clearAll()
  else {
    // 合并：本机所有记录都标成待上传
    for (const t of TABLES) await db.table(t).toCollection().modify({ dirty: 1 })
    await db.images.toCollection().modify({ uploaded: 0 })
  }
  ls.set(OWNER, s.user.id)
  set({ askMerge: null })
  await syncNow()
}

/** 退出登录：本机数据清空，避免下一个人登录后看到 */
export async function signOutAndClear() {
  const s = currentSession()
  await clearAll()
  clearProfile()
  ls.del(OWNER)
  if (s) for (const t of TABLES) ls.del(cursorKey(s.user.id, t))
  await supabase?.auth.signOut()
  set({ state: 'off', lastAt: null, error: null, pending: 0, askMerge: null })
}

/** 在 main.tsx 里调用一次 */
export function startSync() {
  refreshPending()
  if (!supabase) {
    ensureLocalStarter()
    return
  }
  supabase.auth.onAuthStateChange((event, session) => {
    if (session && (event === 'INITIAL_SESSION' || event === 'SIGNED_IN')) requestSync(0)
    if (!session) set({ state: 'off', askMerge: null })
    // 没登录打开时：这台设备加一次入门内容
    if (!session && event === 'INITIAL_SESSION') ensureLocalStarter()
  })
  localChange.addEventListener('change', () => {
    refreshPending()
    if (currentSession()) requestSync(1500)
  })
  window.addEventListener('online', () => requestSync(0))
  // 回到前台时拉一下；切到后台（锁屏、切走、关掉）前把没传的赶紧传上去
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') requestSync(0)
    else if (currentSession() && st.pending > 0) void syncNow()
  })
  setInterval(() => {
    if (document.visibilityState === 'visible' && currentSession()) requestSync(0)
  }, 60000)
}

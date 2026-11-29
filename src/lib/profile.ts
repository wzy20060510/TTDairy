import { useSyncExternalStore } from 'react'
import { currentSession, explain, supabase } from './supabase'

/**
 * 个人资料：用户名（全站唯一）、昵称、生日。
 * 跟着账号存在云端；本机缓存一份，没网时也能显示，修改需要联网。
 */
export interface Profile {
  username: string | null
  nickname: string
  birthday: string | null // YYYY-MM-DD
}

export const USERNAME_RE = /^[a-z0-9_]{3,20}$/
const EMPTY: Profile = { username: null, nickname: '', birthday: null }

interface State {
  userId: string | null
  profile: Profile | null // null = 还没读到
}

let st: State = { userId: null, profile: null }
const subs = new Set<() => void>()
const set = (p: Partial<State>) => {
  st = { ...st, ...p }
  subs.forEach((f) => f())
}

export function useProfile() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => st,
  )
}

const cacheKey = (uid: string) => `ttd-profile-${uid}`
function readCache(uid: string): Profile | null {
  try {
    const v = localStorage.getItem(cacheKey(uid))
    return v ? (JSON.parse(v) as Profile) : null
  } catch {
    return null
  }
}
function writeCache(uid: string, p: Profile) {
  try {
    localStorage.setItem(cacheKey(uid), JSON.stringify(p))
  } catch {
    /* ignore */
  }
}

export async function loadProfile() {
  const s = currentSession()
  if (!supabase || !s) {
    set({ userId: null, profile: null })
    return
  }
  const uid = s.user.id
  if (st.userId !== uid) set({ userId: uid, profile: readCache(uid) })
  const { data, error } = await supabase.from('profiles').select('username, nickname, birthday').eq('user_id', uid).maybeSingle()
  if (error) return // 没网或表还没建：先用缓存
  const p: Profile = data ? { username: data.username, nickname: data.nickname ?? '', birthday: data.birthday } : EMPTY
  writeCache(uid, p)
  if (currentSession()?.user.id === uid) set({ profile: p })
}

/** 返回 null 表示成功，否则是给人看的错误 */
export async function saveProfile(p: Profile): Promise<string | null> {
  const s = currentSession()
  if (!supabase || !s) return '请先登录'
  const row = {
    user_id: s.user.id,
    username: p.username ? p.username.toLowerCase() : null,
    nickname: p.nickname.trim(),
    birthday: p.birthday || null,
    updated_at: new Date().toISOString(),
  }
  const { error } = await supabase.from('profiles').upsert(row, { onConflict: 'user_id' })
  if (error) {
    if (error.code === '23505') return '这个用户名刚被别人用了，换一个吧'
    if (error.code === '23514') return '用户名只能用小写字母、数字和下划线，3 到 20 位'
    if (error.code === 'PGRST205' || error.code === '42P01') return '云端还没有个人资料表：需要先在 Supabase 里运行一次建表 SQL'
    return explain(error)
  }
  const saved: Profile = { username: row.username, nickname: row.nickname, birthday: row.birthday }
  writeCache(s.user.id, saved)
  set({ userId: s.user.id, profile: saved })
  return null
}

/** true 可用，false 被占用，null 查不了（没网等） */
export async function usernameAvailable(name: string): Promise<boolean | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('username_available', { name: name.toLowerCase() })
  return error ? null : (data as boolean)
}

export function clearProfile() {
  if (st.userId) {
    try {
      localStorage.removeItem(cacheKey(st.userId))
    } catch {
      /* ignore */
    }
  }
  set({ userId: null, profile: null })
}

/** 显示用的名字：昵称 > 用户名 > 邮箱 @ 前面那段 */
export function displayName(p: Profile | null, email?: string | null) {
  return p?.nickname || p?.username || (email ? email.split('@')[0] : '')
}

/** 今天是不是生日（2 月 29 日出生的，平年在 2 月 28 日过） */
export function isBirthday(birthday: string | null, today: Date) {
  if (!birthday) return false
  const [, m, d] = birthday.split('-').map(Number)
  const tm = today.getMonth() + 1
  const td = today.getDate()
  if (m === tm && d === td) return true
  const y = today.getFullYear()
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
  return m === 2 && d === 29 && !leap && tm === 2 && td === 28
}

/** 在 main.tsx 里调用一次：登录状态变化时读取资料 */
export function startProfile() {
  if (!supabase) return
  supabase.auth.onAuthStateChange((_e, s) => {
    if (s) setTimeout(loadProfile, 0)
    else set({ userId: null, profile: null })
  })
}

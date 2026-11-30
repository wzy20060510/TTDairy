import { useSyncExternalStore } from 'react'
import { currentSession, explain, supabase } from './supabase'
import { applyPalette, getPalette, isPalette, type Palette } from './theme'

/**
 * 个人资料：用户名（全站唯一）、昵称、生日、头像、配色。
 * 跟着账号存在云端；本机缓存一份，没网时也能显示，修改需要联网。
 */
export interface Profile {
  username: string | null
  nickname: string
  birthday: string | null // YYYY-MM-DD
  avatar: string | null // avatars 桶里的路径
  palette: Palette | null
}

export const USERNAME_RE = /^[a-z0-9_]{3,20}$/
const EMPTY: Profile = { username: null, nickname: '', birthday: null, avatar: null, palette: null }
const COLS = 'username, nickname, birthday, avatar, palette'

const fromRow = (d: Record<string, unknown>): Profile => ({
  username: (d.username as string) ?? null,
  nickname: (d.nickname as string) ?? '',
  birthday: (d.birthday as string) ?? null,
  avatar: (d.avatar as string) ?? null,
  palette: isPalette(d.palette) ? d.palette : null,
})

/** 头像的公开地址（avatars 是公开桶） */
export function avatarUrl(path: string | null | undefined) {
  if (!path || !supabase) return null
  return supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl
}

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
    return v ? { ...EMPTY, ...(JSON.parse(v) as Partial<Profile>) } : null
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
  let { data, error } = await supabase.from('profiles').select(COLS).eq('user_id', uid).maybeSingle()
  if (error?.code === '42703') {
    // 云端还没加 0.2.0 的新列：先按老的读
    ;({ data, error } = await supabase.from('profiles').select('username, nickname, birthday').eq('user_id', uid).maybeSingle())
  }
  if (error) return // 没网或表还没建：先用缓存
  const p: Profile = data ? fromRow(data) : EMPTY
  writeCache(uid, p)
  if (currentSession()?.user.id !== uid) return
  set({ profile: p })
  // 配色跟着账号走：账号里存过就用账号的；没存过就把本机现在的配色存进账号
  if (p.palette && p.palette !== getPalette()) applyPalette(p.palette)
  else if (!p.palette && getPalette() !== 'su') patchProfile({ palette: getPalette() })
}

function friendly(error: { code?: string; message?: string }) {
  if (error.code === '23505') return '这个用户名刚被别人用了，换一个吧'
  if (error.code === '23514') return '用户名只能用小写字母、数字和下划线，3 到 20 位'
  if (error.code === 'PGRST205' || error.code === '42P01') return '云端还没有个人资料表：需要先在 Supabase 里运行一次建表 SQL'
  if (error.code === 'PGRST204' || error.code === '42703') return '云端的个人资料表是旧的：需要在 Supabase 里重新运行一次建表 SQL'
  return explain(error)
}

/** 只改给出的几项（其他项保持云端原样）。返回 null 表示成功，否则是给人看的错误 */
export async function patchProfile(p: Partial<Profile>): Promise<string | null> {
  const s = currentSession()
  if (!supabase || !s) return '请先登录'
  const row: Record<string, unknown> = { user_id: s.user.id, updated_at: new Date().toISOString() }
  if ('username' in p) row.username = p.username ? p.username.toLowerCase() : null
  if ('nickname' in p) row.nickname = (p.nickname ?? '').trim()
  if ('birthday' in p) row.birthday = p.birthday || null
  if ('avatar' in p) row.avatar = p.avatar ?? null
  if ('palette' in p) row.palette = p.palette ?? null
  const { error } = await supabase.from('profiles').upsert(row, { onConflict: 'user_id' })
  if (error) return friendly(error)
  const base = st.userId === s.user.id && st.profile ? st.profile : (readCache(s.user.id) ?? EMPTY)
  const saved: Profile = { ...base }
  for (const k of Object.keys(p) as (keyof Profile)[]) (saved as unknown as Record<string, unknown>)[k] = row[k]
  writeCache(s.user.id, saved)
  set({ userId: s.user.id, profile: saved })
  return null
}

export function saveProfile(p: Pick<Profile, 'username' | 'nickname' | 'birthday'>) {
  return patchProfile(p)
}

/** 换配色：本机马上生效，登录了就存进账号（失败也不影响本机） */
export function choosePalette(p: Palette) {
  applyPalette(p)
  if (currentSession()) patchProfile({ palette: p })
}

/** 上传裁好的头像（正方形 JPEG）。每次换新文件名，免得别人那里缓存着旧图 */
export async function uploadAvatar(blob: Blob): Promise<string | null> {
  const s = currentSession()
  if (!supabase || !s) return '请先登录'
  const old = st.profile?.avatar
  const path = `${s.user.id}/${Date.now().toString(36)}.jpg`
  const { error } = await supabase.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' })
  if (error) return /bucket not found/i.test(error.message) ? '云端还没有头像存储：需要在 Supabase 里重新运行一次建表 SQL' : explain(error)
  const e = await patchProfile({ avatar: path })
  if (e) return e
  if (old) supabase.storage.from('avatars').remove([old]).catch(() => {})
  return null
}

export async function removeAvatar(): Promise<string | null> {
  const old = st.profile?.avatar
  const e = await patchProfile({ avatar: null })
  if (!e && old && supabase) supabase.storage.from('avatars').remove([old]).catch(() => {})
  return e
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

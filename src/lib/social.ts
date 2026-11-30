import { useEffect, useState, useSyncExternalStore } from 'react'
import { uid } from '../db'
import { compress } from './images'
import { avatarUrl, useProfile } from './profile'
import { currentSession, explain, supabase } from './supabase'

/* ======================================================================
 * 朋友：好友关系、时刻（帖子 / 点赞 / 评论）、睡眠评价、消息
 * 这些都只在云端，不进本地库；没网时看不了
 * ==================================================================== */

export interface Person {
  user_id: string
  username: string | null
  nickname: string
  avatar: string | null
}

const me = () => currentSession()?.user.id ?? null

/** 把 Supabase 报错变成一句话；表还没建时提示去跑 SQL */
export function socialError(e: unknown) {
  const err = e as { code?: string; message?: string }
  if (err?.code === 'PGRST202' || err?.code === 'PGRST205' || err?.code === '42P01' || err?.code === '42883')
    return '云端还没有朋友功能的表：需要在 Supabase 里重新运行一次建表 SQL'
  return explain(e)
}

/* ---------------- 名字和头像（缓存） ---------------- */

const people = new Map<string, Person>()
const loading = new Set<string>()
let pver = 0
const psubs = new Set<() => void>()
const bump = () => {
  pver++
  psubs.forEach((f) => f())
}

export function rememberPeople(list: Person[]) {
  for (const p of list) people.set(p.user_id, { ...p, nickname: p.nickname ?? '' })
  if (list.length) bump()
}

/** force：已经缓存过的也重新取（好友换了头像、改了昵称） */
export async function loadPeople(ids: string[], force = false) {
  const need = [...new Set(ids)].filter((i) => i && (force || !people.has(i)) && !loading.has(i))
  if (!need.length || !supabase) return
  need.forEach((i) => loading.add(i))
  const { data } = await supabase.rpc('people', { ids: need })
  need.forEach((i) => loading.delete(i))
  // 没建资料的人也记一个空的，免得反复去查
  const got = new Map(((data as Person[]) ?? []).map((p) => [p.user_id, p]))
  for (const i of need) people.set(i, got.get(i) ?? { user_id: i, username: null, nickname: '', avatar: null })
  bump()
}

/** 拿一组人的资料；自己的资料直接用本机的（改了头像马上能看到） */
export function usePeople(ids: string[]) {
  useSyncExternalStore(
    (f) => {
      psubs.add(f)
      return () => psubs.delete(f)
    },
    () => pver,
  )
  const { profile, userId } = useProfile()
  const key = [...new Set(ids)].sort().join(',')
  useEffect(() => {
    loadPeople(key ? key.split(',') : [])
  }, [key])
  return (id: string): Person | undefined => {
    if (id === userId && profile) return { user_id: id, username: profile.username, nickname: profile.nickname, avatar: profile.avatar }
    return people.get(id)
  }
}

export async function findPerson(name: string): Promise<Person | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('find_person', { name: name.trim().toLowerCase() })
  if (error) throw new Error(socialError(error))
  const p = (data as Person[])?.[0] ?? null
  if (p) rememberPeople([p])
  return p
}

/* ---------------- 好友关系 ---------------- */

export interface Links {
  friends: { id: string; since: string }[]
  incoming: { id: string; at: string }[] // 别人加我，我还没同意
  outgoing: { id: string; at: string }[] // 我加别人，对方还没同意
}

async function fetchLinks(): Promise<Links> {
  const my = me()
  if (!supabase || !my) return { friends: [], incoming: [], outgoing: [] }
  const { data, error } = await supabase.from('friend_links').select('from_id, to_id, created_at')
  if (error) throw error
  const rows = data as { from_id: string; to_id: string; created_at: string }[]
  const out = new Map(rows.filter((r) => r.from_id === my).map((r) => [r.to_id, r.created_at]))
  const inc = new Map(rows.filter((r) => r.to_id === my).map((r) => [r.from_id, r.created_at]))
  const friends: Links['friends'] = []
  const incoming: Links['incoming'] = []
  const outgoing: Links['outgoing'] = []
  for (const [id, at] of inc) {
    const o = out.get(id)
    if (o) friends.push({ id, since: o > at ? o : at })
    else incoming.push({ id, at })
  }
  for (const [id, at] of out) if (!inc.has(id)) outgoing.push({ id, at })
  incoming.sort((a, b) => b.at.localeCompare(a.at))
  return { friends, incoming, outgoing }
}

/** 加好友 / 同意申请（对方已经加过我时，这一步就成了好友） */
export async function addFriend(id: string) {
  if (!supabase) return
  const { error } = await supabase.from('friend_links').insert({ to_id: id })
  if (error && error.code !== '23505') throw new Error(socialError(error))
  await refreshSocial()
}

/** 拒绝别人的申请 */
export async function declineFriend(id: string) {
  const my = me()
  if (!supabase || !my) return
  const { error } = await supabase.from('friend_links').delete().eq('from_id', id).eq('to_id', my)
  if (error) throw new Error(socialError(error))
  await refreshSocial()
}

/** 撤回申请 / 删除好友：两个方向都删 */
export async function removeFriend(id: string) {
  const my = me()
  if (!supabase || !my) return
  const { error } = await supabase
    .from('friend_links')
    .delete()
    .or(`and(from_id.eq.${my},to_id.eq.${id}),and(from_id.eq.${id},to_id.eq.${my})`)
  if (error) throw new Error(socialError(error))
  await refreshSocial()
}

/* ---------------- 作息 ---------------- */

export interface Span {
  start: number
  end: number
}

export async function friendSleeps(id: string, from: number, to: number): Promise<Span[]> {
  if (!supabase) return []
  const { data, error } = await supabase.rpc('friend_sleeps', { friend: id, from_ms: from, to_ms: to })
  if (error) throw new Error(socialError(error))
  return (data as { start_at: number; end_at: number }[]).map((r) => ({ start: Number(r.start_at), end: Number(r.end_at) }))
}

export async function friendsSleeps(from: number, to: number): Promise<Map<string, Span[]>> {
  const m = new Map<string, Span[]>()
  if (!supabase) return m
  const { data, error } = await supabase.rpc('friends_sleeps', { from_ms: from, to_ms: to })
  if (error) throw new Error(socialError(error))
  for (const r of data as { user_id: string; start_at: number; end_at: number }[]) {
    m.set(r.user_id, [...(m.get(r.user_id) ?? []), { start: Number(r.start_at), end: Number(r.end_at) }])
  }
  return m
}

/* ---------------- 睡眠评价 ---------------- */

export const RATINGS: { v: 1 | 2 | 3; text: string }[] = [
  { v: 1, text: '睡得很香，继续坚持' },
  { v: 2, text: '睡得太少，早点休息' },
  { v: 3, text: '睡得太多，起来干活' },
]
export const ratingText = (v: number) => RATINGS.find((r) => r.v === v)?.text ?? ''

export interface Rating {
  day: string
  rater_id: string
  choice: 1 | 2 | 3
  updated_at: string
}

export async function fetchRatings(target: string, fromDay: string, toDay: string): Promise<Rating[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('sleep_ratings')
    .select('day, rater_id, choice, updated_at')
    .eq('target_id', target)
    .gte('day', fromDay)
    .lte('day', toDay)
    .order('updated_at')
  if (error) throw new Error(socialError(error))
  return data as Rating[]
}

/** 评价某一晚；choice 为 null 表示取消 */
export async function rate(target: string, day: string, choice: 1 | 2 | 3 | null) {
  const my = me()
  if (!supabase || !my) return
  const { error } =
    choice == null
      ? await supabase.from('sleep_ratings').delete().eq('target_id', target).eq('day', day).eq('rater_id', my)
      : await supabase
          .from('sleep_ratings')
          .upsert({ target_id: target, day, rater_id: my, choice }, { onConflict: 'target_id,day,rater_id' })
  if (error) throw new Error(error.code === '42501' ? '只能评价好友的睡眠' : socialError(error))
}

/* ---------------- 时刻 ---------------- */

export interface Comment {
  id: string
  post_id: string
  user_id: string
  reply_to: string | null
  body: string
  created_at: string
}
export interface Post {
  id: string
  user_id: string
  body: string
  images: string[]
  from_note: boolean
  created_at: string
  post_likes: { user_id: string; created_at: string }[]
  post_comments: Comment[]
}

const POST_COLS = '*, post_likes(user_id, created_at), post_comments(id, post_id, user_id, reply_to, body, created_at)'
const tidy = (p: Post): Post => ({
  ...p,
  images: Array.isArray(p.images) ? p.images : [],
  post_likes: [...(p.post_likes ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at)),
  post_comments: [...(p.post_comments ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at)),
})

export const FEED_PAGE = 20

/** 时刻列表：自己和好友的帖子，新的在前；before 用来翻页 */
export async function fetchFeed(before?: string): Promise<Post[]> {
  if (!supabase) return []
  let q = supabase.from('posts').select(POST_COLS).order('created_at', { ascending: false }).limit(FEED_PAGE)
  if (before) q = q.lt('created_at', before)
  const { data, error } = await q
  if (error) throw new Error(socialError(error))
  return (data as Post[]).map(tidy)
}

export async function fetchPost(id: string): Promise<Post | null> {
  if (!supabase) return null
  const { data, error } = await supabase.from('posts').select(POST_COLS).eq('id', id).maybeSingle()
  if (error) throw new Error(socialError(error))
  return data ? tidy(data as Post) : null
}

export const MAX_IMAGES = 9

export async function createPost(body: string, images: Blob[], fromNote = false) {
  const my = me()
  if (!supabase || !my) throw new Error('请先登录')
  const id = uid()
  const paths: string[] = []
  try {
    for (const [i, b] of images.slice(0, MAX_IMAGES).entries()) {
      const path = `${my}/${id}/${i}-${Date.now().toString(36)}.jpg`
      const file = b.type === 'image/jpeg' && b.size < 900_000 ? b : await compress(b)
      const { error } = await supabase.storage.from('moments').upload(path, file, { contentType: file.type || 'image/jpeg' })
      if (error) throw new Error(/bucket not found/i.test(error.message) ? '云端还没有时刻的图片存储：需要在 Supabase 里重新运行一次建表 SQL' : explain(error))
      paths.push(path)
    }
    const { error } = await supabase.from('posts').insert({ id, body: body.trim(), images: paths, from_note: fromNote })
    if (error) throw new Error(socialError(error))
  } catch (e) {
    if (paths.length) supabase.storage.from('moments').remove(paths).catch(() => {})
    throw e
  }
  return id
}

export async function deletePost(p: Post) {
  if (!supabase) return
  const { error } = await supabase.from('posts').delete().eq('id', p.id)
  if (error) throw new Error(socialError(error))
  if (p.images.length) supabase.storage.from('moments').remove(p.images).catch(() => {})
}

export async function setLike(postId: string, on: boolean) {
  const my = me()
  if (!supabase || !my) return
  const { error } = on
    ? await supabase.from('post_likes').insert({ post_id: postId })
    : await supabase.from('post_likes').delete().eq('post_id', postId).eq('user_id', my)
  if (error && error.code !== '23505') throw new Error(socialError(error))
}

export async function addComment(postId: string, body: string, replyTo: string | null): Promise<Comment> {
  if (!supabase) throw new Error('请先登录')
  const { data, error } = await supabase
    .from('post_comments')
    .insert({ post_id: postId, body: body.trim(), reply_to: replyTo })
    .select('id, post_id, user_id, reply_to, body, created_at')
    .single()
  if (error) throw new Error(socialError(error))
  return data as Comment
}

export async function deleteComment(id: string) {
  if (!supabase) return
  const { error } = await supabase.from('post_comments').delete().eq('id', id)
  if (error) throw new Error(socialError(error))
}

/* 时刻的图片在私有桶里，用 1 小时有效的临时地址显示 */
const signed = new Map<string, { url: string; exp: number }>()
export function useMomentUrls(paths: string[]) {
  const key = paths.join('|')
  const [, force] = useState(0)
  useEffect(() => {
    if (!supabase || !paths.length) return
    const now = Date.now()
    const need = paths.filter((p) => (signed.get(p)?.exp ?? 0) < now + 60000)
    if (!need.length) return
    let alive = true
    supabase.storage
      .from('moments')
      .createSignedUrls(need, 3600)
      .then(({ data }) => {
        for (const r of data ?? []) if (r.signedUrl && r.path) signed.set(r.path, { url: r.signedUrl, exp: now + 3600_000 })
        if (alive) force((x) => x + 1)
      })
    return () => {
      alive = false
    }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return (p: string) => signed.get(p)?.url
}

/* ---------------- 消息和红点 ---------------- */

export interface InboxItem {
  kind: 'like' | 'comment' | 'reply' | 'rating'
  actor: string
  post_id: string | null
  day: string | null
  choice: number | null
  body: string | null
  at: string
}

interface SocialState {
  ready: boolean
  links: Links
  inbox: InboxItem[]
  seenAt: string
  error: string | null
}

const EMPTY_LINKS: Links = { friends: [], incoming: [], outgoing: [] }
let st: SocialState = { ready: false, links: EMPTY_LINKS, inbox: [], seenAt: '', error: null }
const subs = new Set<() => void>()
const set = (p: Partial<SocialState>) => {
  st = { ...st, ...p }
  subs.forEach((f) => f())
}

export function useSocial() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => st,
  )
}

const seenKey = (u: string) => `ttd-inbox-seen-${u}`
function readSeen(u: string) {
  try {
    return localStorage.getItem(seenKey(u)) ?? ''
  } catch {
    return ''
  }
}

/** 没看过的消息条数（打开消息页之后清零） */
export const unreadCount = (s: SocialState) => s.inbox.filter((i) => i.at > s.seenAt).length
/** “朋友”上的红点：有新申请或新消息 */
export const badgeCount = (s: SocialState) => s.links.incoming.length + unreadCount(s)

export function markInboxSeen() {
  const u = me()
  if (!u || !st.inbox.length) return
  const latest = st.inbox[0].at
  if (latest <= st.seenAt) return
  try {
    localStorage.setItem(seenKey(u), latest)
  } catch {
    /* ignore */
  }
  set({ seenAt: latest })
}

let busy: Promise<void> | null = null
export function refreshSocial(): Promise<void> {
  if (busy) return busy
  busy = (async () => {
    const u = me()
    if (!supabase || !u) {
      set({ ready: false, links: EMPTY_LINKS, inbox: [], seenAt: '', error: null })
      return
    }
    try {
      const since = new Date(Date.now() - 30 * 86400000).toISOString()
      const [links, inbox] = await Promise.all([fetchLinks(), supabase.rpc('inbox', { since })])
      if (inbox.error) throw inbox.error
      if (me() !== u) return
      const items = inbox.data as InboxItem[]
      let seenAt = readSeen(u)
      // 第一次用：以前的不算新消息
      if (!seenAt) {
        seenAt = items[0]?.at ?? new Date().toISOString()
        try {
          localStorage.setItem(seenKey(u), seenAt)
        } catch {
          /* ignore */
        }
      }
      set({ ready: true, links, inbox: items, seenAt, error: null })
      loadPeople([...links.friends.map((f) => f.id), ...links.incoming.map((f) => f.id), ...links.outgoing.map((f) => f.id), ...items.map((i) => i.actor)], true)
    } catch (e) {
      set({ ready: true, error: socialError(e) })
    }
  })().finally(() => {
    busy = null
  })
  return busy
}

/** 在 main.tsx 里调用一次：登录后每分钟刷新一次红点，切回前台时也刷新 */
export function startSocial() {
  if (!supabase) return
  supabase.auth.onAuthStateChange((e) => {
    if (e === 'SIGNED_IN' || e === 'INITIAL_SESSION' || e === 'SIGNED_OUT') setTimeout(refreshSocial, 0)
  })
  setInterval(() => {
    if (document.visibilityState === 'visible' && navigator.onLine) refreshSocial()
  }, 60000)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshSocial()
  })
  window.addEventListener('online', () => refreshSocial())
}

/* ---------------- 小工具 ---------------- */

/** 简单的异步加载：返回数据、错误和重新加载 */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true })
  const [n, setN] = useState(0)
  useEffect(() => {
    let alive = true
    setState((s) => ({ ...s, loading: true }))
    fn().then(
      (data) => alive && setState({ data, loading: false }),
      (e) => alive && setState({ error: e instanceof Error ? e.message : socialError(e), loading: false }),
    )
    return () => {
      alive = false
    }
  }, [...deps, n]) // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, reload: () => setN((x) => x + 1), set: (data: T) => setState({ data, loading: false }) }
}

/** “刚刚 / 5 分钟前 / 今天 14:20 / 昨天 / 11月3日” */
export function timeAgo(iso: string, now = Date.now()) {
  const t = new Date(iso).getTime()
  const m = Math.floor((now - t) / 60000)
  if (m < 1) return '刚刚'
  if (m < 60) return `${m} 分钟前`
  const d = new Date(t)
  const today = new Date(now)
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400000)
  if (days === 0) return hhmm
  if (days === 1) return `昨天 ${hhmm}`
  if (d.getFullYear() === today.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
}

export { avatarUrl }

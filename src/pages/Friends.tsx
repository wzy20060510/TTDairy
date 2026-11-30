import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { LoginSheet } from '../components/account'
import { Avatar, AvatarRow, nameOf } from '../components/Avatar'
import { IChat, IClose, IDown, IHeart, IImage, ILeft, IPlus, IRight, ISearch } from '../components/Icons'
import { ConfirmButton, Seg, Sheet } from '../components/ui'
import { useSleeps } from '../db'
import { addDays, durText, hm, md, parseYmd, startOfDay, useNow, WD, ymd } from '../lib/date'
import { isEnter } from '../lib/keys'
import { go } from '../lib/nav'
import { useProfile } from '../lib/profile'
import { dayStats, isNap, sleepDay, summary, type SleepLike } from '../lib/sleep'
import {
  addComment,
  addFriend,
  createPost,
  declineFriend,
  deleteComment,
  deletePost,
  fetchFeed,
  fetchPost,
  fetchRatings,
  FEED_PAGE,
  findPerson,
  friendSleeps,
  friendsSleeps,
  markInboxSeen,
  MAX_IMAGES,
  rate,
  RATINGS,
  ratingText,
  refreshSocial,
  removeFriend,
  setLike,
  timeAgo,
  unreadCount,
  useLoad,
  useMomentUrls,
  usePeople,
  useSocial,
  type Person,
  type Post,
  type Rating,
} from '../lib/social'
import { cloudEnabled, useSession } from '../lib/supabase'
import { RangeToolbar, SleepChart, SleepStats, useSleepRange } from './SleepView'

/* 发了新帖子以后，让时刻列表刷新 */
const feedEvents = new EventTarget()
const feedChanged = () => feedEvents.dispatchEvent(new Event('change'))

const back = (fallback: string) => {
  if (window.history.length > 1) window.history.back()
  else go(fallback)
}

export default function Friends({ sub, arg }: { sub?: string; arg?: string }) {
  const { session, ready } = useSession()
  const [login, setLogin] = useState(false)

  if (!cloudEnabled) {
    return (
      <div className="page">
        <h1 className="h1 sm">朋友</h1>
        <div className="empty">还没有配置云端，朋友功能用不了。</div>
      </div>
    )
  }
  if (!ready) return <div className="page" />
  if (!session) {
    return (
      <div className="page">
        <h1 className="h1 sm">朋友</h1>
        <div className="notice">
          <p>
            <b>登录后才能用朋友功能</b>
            <br />
            加好友、看彼此的作息、互相评价睡眠，在“时刻”里分享近况。
          </p>
        </div>
        <div>
          <button className="btn solid" onClick={() => setLogin(true)}>
            登录
          </button>
        </div>
        {login && <LoginSheet onClose={() => setLogin(false)} />}
      </div>
    )
  }

  if (sub === 'u' && arg) return <PersonPage key={arg} id={arg} />
  if (sub === 'post' && arg) return <PostPage key={arg} id={arg} />
  if (sub === 'inbox') return <InboxPage />
  return <FriendsHome tab={sub === 'list' ? 'list' : 'moments'} />
}

/* ======================= 首页：时刻 + 好友 ======================= */

function FriendsHome({ tab }: { tab: 'moments' | 'list' }) {
  const s = useSocial()
  const [compose, setCompose] = useState(false)
  const inc = s.links.incoming.length
  useEffect(() => {
    refreshSocial()
  }, [])

  return (
    <div className="page tight fr-page">
      <header className="rec-head">
        <div className="page-head" style={{ alignItems: 'center' }}>
          <h1 className="h1 sm">朋友</h1>
          <button className="fab" aria-label="发时刻" onClick={() => setCompose(true)}>
            <IPlus size={20} sw={2} />
          </button>
        </div>
        <div className="rec-seg fr-seg">
          <Seg
            full
            label="朋友"
            options={[
              { value: 'moments', label: unreadCount(s) ? `时刻 · ${unreadCount(s)}` : '时刻' },
              { value: 'list', label: inc ? `好友 · ${inc}` : '好友' },
            ]}
            value={tab}
            onChange={(v) => go('#/friends/' + v)}
          />
        </div>
      </header>
      {s.error && <p className="hint warn">{s.error}</p>}
      <div className="fr-cols">
        <section className={'fr-col' + (tab === 'moments' ? ' on' : '')} aria-label="时刻">
          <Moments onCompose={() => setCompose(true)} />
        </section>
        <section className={'fr-col' + (tab === 'list' ? ' on' : '')} aria-label="好友">
          <FriendList />
        </section>
      </div>
      {compose && <ComposeSheet onClose={() => setCompose(false)} />}
    </div>
  )
}

/* ---------------- 时刻 ---------------- */

function Moments({ onCompose }: { onCompose: () => void }) {
  const s = useSocial()
  const unread = unreadCount(s)
  const [posts, setPosts] = useState<Post[] | null>(null)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const now = useNow(60000)
  const get = usePeople(s.inbox.filter((i) => i.at > s.seenAt).map((i) => i.actor))

  const load = async () => {
    setErr('')
    try {
      const list = await fetchFeed()
      setPosts(list)
      setMore(list.length === FEED_PAGE)
    } catch (e) {
      setErr((e as Error).message)
      setPosts((p) => p ?? [])
    }
  }
  // 进来时加载；发了新帖、切回前台、每隔一分钟都刷新一次（翻过页的就不自动刷新，免得列表跳）
  const pages = useRef(1)
  useEffect(() => {
    load()
    const f = () => {
      pages.current = 1
      load()
    }
    const tick = () => {
      if (document.visibilityState === 'visible' && pages.current === 1) load()
    }
    feedEvents.addEventListener('change', f)
    document.addEventListener('visibilitychange', tick)
    const t = setInterval(tick, 60000)
    return () => {
      feedEvents.removeEventListener('change', f)
      document.removeEventListener('visibilitychange', tick)
      clearInterval(t)
    }
  }, [])

  const loadMore = async () => {
    if (!posts?.length) return
    setBusy(true)
    try {
      const list = await fetchFeed(posts[posts.length - 1].created_at)
      pages.current++
      setPosts([...posts, ...list])
      setMore(list.length === FEED_PAGE)
    } catch (e) {
      setErr((e as Error).message)
    }
    setBusy(false)
  }

  const fresh = [...new Map(s.inbox.filter((i) => i.at > s.seenAt).map((i) => [i.actor, i.actor])).values()]

  return (
    <>
      <div className="fr-col-head">
        <h2 className="label">时刻</h2>
        <button className="text-btn" onClick={() => go('#/friends/inbox')}>
          消息
        </button>
      </div>
      {unread > 0 && (
        <button className="inbox-banner" onClick={() => go('#/friends/inbox')}>
          <AvatarRow people={fresh.map((id) => ({ user_id: id, ...get(id) }))} size={26} max={3} />
          <span>{unread} 条新消息</span>
          <IRight size={16} />
        </button>
      )}
      {err && <p className="hint warn">{err}</p>}
      {posts === null && <div className="empty">正在加载……</div>}
      {posts?.length === 0 && !err && (
        <div className="empty">
          还没有动态。
          <button className="text-btn" onClick={onCompose}>
            发第一条
          </button>
        </div>
      )}
      <div className="feed">
        {posts?.map((p) => (
          <PostCard
            key={p.id}
            post={p}
            now={now}
            onChange={(np) => setPosts((list) => list?.map((x) => (x.id === np.id ? np : x)) ?? null)}
            onDeleted={() => setPosts((list) => list?.filter((x) => x.id !== p.id) ?? null)}
          />
        ))}
      </div>
      {more && (
        <div>
          <button className="btn ghost sm" disabled={busy} onClick={loadMore}>
            {busy ? '正在加载……' : '加载更多'}
          </button>
        </div>
      )}
    </>
  )
}

function PostCard({
  post,
  now,
  onChange,
  onDeleted,
}: {
  post: Post
  now: number
  onChange: (p: Post) => void
  onDeleted: () => void
}) {
  const { session } = useSession()
  const my = session?.user.id ?? ''
  const ids = [post.user_id, ...post.post_likes.map((l) => l.user_id), ...post.post_comments.flatMap((c) => [c.user_id, c.reply_to ?? ''])]
  const get = usePeople(ids.filter(Boolean))
  const author = get(post.user_id)
  const mine = post.user_id === my
  const liked = post.post_likes.some((l) => l.user_id === my)
  const [box, setBox] = useState<{ to: string | null } | null>(null)
  const [text, setText] = useState('')
  const [active, setActive] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const [sending, setSending] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (box) inputRef.current?.focus()
  }, [box])

  const refresh = async () => {
    const np = await fetchPost(post.id).catch(() => null)
    if (np) onChange(np)
  }
  const toggleLike = async () => {
    setErr('')
    const likes = liked ? post.post_likes.filter((l) => l.user_id !== my) : [...post.post_likes, { user_id: my, created_at: new Date().toISOString() }]
    onChange({ ...post, post_likes: likes })
    try {
      await setLike(post.id, !liked)
    } catch (e) {
      setErr((e as Error).message)
    }
    refresh()
  }
  const send = async () => {
    const body = text.trim()
    if (!body || sending) return
    setSending(true)
    setErr('')
    try {
      const c = await addComment(post.id, body, box?.to ?? null)
      onChange({ ...post, post_comments: [...post.post_comments, c] })
      setText('')
      setBox(null)
    } catch (e) {
      setErr((e as Error).message)
    }
    setSending(false)
  }
  const removeComment = async (id: string) => {
    setActive(null)
    onChange({ ...post, post_comments: post.post_comments.filter((c) => c.id !== id) })
    try {
      await deleteComment(id)
    } catch (e) {
      setErr((e as Error).message)
      refresh()
    }
  }

  return (
    <article className="post">
      <a href={'#/friends/u/' + post.user_id} className="post-av" aria-label={nameOf(author) + '的主页'}>
        <Avatar p={author} size={42} />
      </a>
      <div className="post-main">
        <div className="post-head">
          <a className="post-name" href={'#/friends/u/' + post.user_id}>
            {nameOf(author)}
          </a>
          {post.from_note && <span className="post-tag">来自感想</span>}
        </div>
        {post.body && <p className="post-body">{post.body}</p>}
        {post.images.length > 0 && <PostImages paths={post.images} />}
        <div className="post-foot">
          <span className="post-time">{timeAgo(post.created_at, now)}</span>
          {mine && (
            <InlineConfirm
              label="删除"
              confirm="确认删除"
              onConfirm={async () => {
                try {
                  await deletePost(post)
                  onDeleted()
                } catch (e) {
                  setErr((e as Error).message)
                }
              }}
            />
          )}
          <span className="grow" />
          <button className={'post-act' + (liked ? ' on' : '')} onClick={toggleLike} aria-pressed={liked}>
            <IHeart size={18} filled={liked} />
            {liked ? '已赞' : '赞'}
          </button>
          <button className="post-act" onClick={() => setBox(box && box.to === null ? null : { to: null })}>
            <IChat size={18} />
            评论
          </button>
        </div>
        {(post.post_likes.length > 0 || post.post_comments.length > 0) && (
          <div className="post-social">
            {post.post_likes.length > 0 && (
              <div className="post-likes">
                <IHeart size={14} filled />
                <span>
                  {post.post_likes.map((l, i) => (
                    <span key={l.user_id}>
                      {i > 0 && '，'}
                      <a href={'#/friends/u/' + l.user_id}>{nameOf(get(l.user_id))}</a>
                    </span>
                  ))}
                </span>
              </div>
            )}
            {post.post_comments.map((c) => {
              const canDelete = c.user_id === my || mine
              return (
                <div key={c.id} className="cmt-wrap">
                  <button
                    className="cmt"
                    onClick={() => {
                      if (c.user_id !== my && !mine) setBox({ to: c.user_id })
                      else setActive(active === c.id ? null : c.id)
                    }}
                  >
                    <b>{nameOf(get(c.user_id))}</b>
                    {c.reply_to && (
                      <>
                        {' 回复 '}
                        <b>{nameOf(get(c.reply_to))}</b>
                      </>
                    )}
                    ：{c.body}
                  </button>
                  {active === c.id && (
                    <div className="cmt-acts">
                      {c.user_id !== my && (
                        <button
                          className="text-btn"
                          onClick={() => {
                            setActive(null)
                            setBox({ to: c.user_id })
                          }}
                        >
                          回复
                        </button>
                      )}
                      {canDelete && <InlineConfirm label="删除" confirm="确认删除" onConfirm={() => removeComment(c.id)} />}
                      <button className="text-btn" onClick={() => setActive(null)}>
                        取消
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
        {box && (
          <div className="cmt-box">
            <input
              ref={inputRef}
              placeholder={box.to ? `回复 ${nameOf(get(box.to))}` : '写评论'}
              aria-label="评论"
              maxLength={1000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (isEnter(e)) send()
                else if (e.key === 'Escape') setBox(null)
              }}
            />
            <button className="btn solid sm" disabled={!text.trim() || sending} onClick={send}>
              发送
            </button>
          </div>
        )}
        {err && <p className="hint warn">{err}</p>}
      </div>
    </article>
  )
}

/** 点一下变成“确认删除”，5 秒内再点才执行 */
function InlineConfirm({ label, confirm, onConfirm }: { label: string; confirm: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 5000)
    return () => clearTimeout(t)
  }, [armed])
  return (
    <button className={'text-btn' + (armed ? ' warn' : '')} onClick={() => (armed ? onConfirm() : setArmed(true))}>
      {armed ? confirm : label}
    </button>
  )
}

function PostImages({ paths }: { paths: string[] }) {
  const url = useMomentUrls(paths)
  const [view, setView] = useState<number | null>(null)
  const n = paths.length
  const cls = n === 1 ? 'one' : n === 2 || n === 4 ? 'two' : 'three'
  return (
    <>
      <div className={'post-imgs ' + cls}>
        {paths.map((p, i) => (
          <button key={p} className="post-img" onClick={() => setView(i)} aria-label={`查看第 ${i + 1} 张图`}>
            {url(p) && <img src={url(p)} alt="" loading="lazy" />}
          </button>
        ))}
      </div>
      {view != null && <Viewer urls={paths.map((p) => url(p))} index={view} onIndex={setView} onClose={() => setView(null)} />}
    </>
  )
}

function Viewer({ urls, index, onIndex, onClose }: { urls: (string | undefined)[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1)
      else if (e.key === 'ArrowRight' && index < urls.length - 1) onIndex(index + 1)
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [index, urls.length, onClose, onIndex])
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label="图片" onClick={onClose}>
      {urls[index] && <img src={urls[index]} alt="" />}
      <button className="icon-btn" aria-label="关闭" onClick={onClose}>
        <IClose size={22} />
      </button>
      {urls.length > 1 && (
        <>
          <span className="lb-count">
            {index + 1} / {urls.length}
          </span>
          {index > 0 && (
            <button
              className="icon-btn lb-prev"
              aria-label="上一张"
              onClick={(e) => {
                e.stopPropagation()
                onIndex(index - 1)
              }}
            >
              <ILeft size={24} />
            </button>
          )}
          {index < urls.length - 1 && (
            <button
              className="icon-btn lb-next"
              aria-label="下一张"
              onClick={(e) => {
                e.stopPropagation()
                onIndex(index + 1)
              }}
            >
              <IRight size={24} />
            </button>
          )}
        </>
      )}
    </div>
  )
}

/** 发时刻：文字 + 最多 9 张图。从感想转发时带着感想的文字和图片 */
export function ComposeSheet({
  initialText = '',
  initialImages = [],
  fromNote = false,
  onClose,
  onDone,
}: {
  initialText?: string
  initialImages?: Blob[]
  fromNote?: boolean
  onClose: () => void
  onDone?: () => void
}) {
  const [text, setText] = useState(initialText)
  const [imgs, setImgs] = useState<{ blob: Blob; url: string }[]>(() =>
    initialImages.slice(0, MAX_IMAGES).map((b) => ({ blob: b, url: URL.createObjectURL(b) })),
  )
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const ref = useRef<HTMLTextAreaElement>(null)
  const urls = useRef<string[]>([])
  urls.current = imgs.map((i) => i.url)
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), [])
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.max(120, el.scrollHeight) + 'px'
  }, [text])

  const add = (files: FileList | null) => {
    if (!files) return
    const room = MAX_IMAGES - imgs.length
    const list = Array.from(files)
      .filter((f) => f.type.startsWith('image/'))
      .slice(0, room)
      .map((f) => ({ blob: f as Blob, url: URL.createObjectURL(f) }))
    setImgs([...imgs, ...list])
    if (files.length > room) setErr(`最多 ${MAX_IMAGES} 张图`)
  }
  const publish = async () => {
    if (busy || (!text.trim() && !imgs.length)) return
    setBusy(true)
    setErr('')
    try {
      await createPost(text, imgs.map((i) => i.blob), fromNote)
      feedChanged()
      onDone?.()
      onClose()
    } catch (e) {
      setErr((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Sheet
      title={fromNote ? '发到时刻' : '发时刻'}
      onClose={busy ? undefined : onClose}
      onSave={publish}
      saveLabel={busy ? '发布中…' : '发布'}
      saveDisabled={busy || (!text.trim() && !imgs.length)}
    >
      <textarea
        ref={ref}
        className="compose-text"
        placeholder="这一刻的想法……"
        aria-label="内容"
        maxLength={5000}
        value={text}
        autoFocus={!initialText}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="img-grid">
        {imgs.map((im, i) => (
          <div key={im.url} className="img-cell">
            <img src={im.url} alt="" />
            <button
              className="img-del"
              aria-label="移除这张图片"
              onClick={() => {
                URL.revokeObjectURL(im.url)
                setImgs(imgs.filter((_, j) => j !== i))
              }}
            >
              <IClose size={16} sw={2.2} />
            </button>
          </div>
        ))}
        {imgs.length < MAX_IMAGES && (
          <label className="img-add">
            <input
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              onChange={(e) => {
                add(e.target.files)
                e.target.value = ''
              }}
            />
            <IImage size={22} />
            添加图片
          </label>
        )}
      </div>
      <p className="hint">只有你的好友能看到。</p>
      {err && <p className="hint warn">{err}</p>}
    </Sheet>
  )
}

/* ---------------- 好友列表 ---------------- */

function FriendList() {
  const { session } = useSession()
  const my = session?.user.id ?? ''
  const { profile } = useProfile()
  const s = useSocial()
  const { friends, incoming, outgoing } = s.links
  const get = usePeople([my, ...friends.map((f) => f.id), ...incoming.map((f) => f.id), ...outgoing.map((f) => f.id)])
  const now = useNow(60000)
  const today = ymd(new Date(now))

  const fkey = friends.map((f) => f.id).sort().join(',')
  const last = useLoad(
    () => (fkey ? friendsSleeps(startOfDay(new Date(now)).getTime() - 86400000, now + 60000) : Promise.resolve(new Map())),
    [fkey, today],
  )

  const sorted = [...friends].sort((a, b) => nameOf(get(a.id), '').localeCompare(nameOf(get(b.id), ''), 'zh'))

  return (
    <>
      <div className="fr-col-head solo">
        <h2 className="label">好友</h2>
      </div>
      <a className="fr-me" href={'#/friends/u/' + my}>
        <Avatar p={get(my)} size={48} />
        <span className="grow" style={{ minWidth: 0 }}>
          <span className="fr-name ellipsis">{nameOf(get(my), '我')}</span>
          <span className="sub ellipsis">我的主页</span>
        </span>
        <IRight size={18} />
      </a>

      {profile && !profile.username && (
        <a className="notice" href="#/me" style={{ textDecoration: 'none' }}>
          <p>
            <b>先设置一个用户名</b>
            <br />
            朋友要搜你的用户名才能加你，点这里去设置。
          </p>
        </a>
      )}

      <AddFriend />

      {incoming.length > 0 && (
        <section className="sec">
          <h3 className="label">新的朋友</h3>
          {incoming.map((r) => (
            <RequestRow key={r.id} p={get(r.id)} id={r.id} kind="in" />
          ))}
        </section>
      )}

      <section className="sec">
        <h3 className="label">好友{friends.length ? ` · ${friends.length}` : ''}</h3>
        {!s.ready && <div className="empty">正在加载……</div>}
        {s.ready && friends.length === 0 && <div className="empty">还没有好友。在上面输入朋友的用户名就能加。</div>}
        {sorted.map((f) => {
          const spans = (last.data as Map<string, SleepLike[]> | undefined)?.get(f.id) ?? []
          const st = dayStats(spans, [today])[0]
          const p = get(f.id)
          return (
            <a key={f.id} className="fr-row" href={'#/friends/u/' + f.id}>
              <Avatar p={p} size={40} />
              <span className="grow" style={{ minWidth: 0 }}>
                <span className="fr-name ellipsis">{nameOf(p)}</span>
                {p?.username && <span className="sub ellipsis">@{p.username}</span>}
              </span>
              <span className="fr-last">{st.night > 0 ? `昨晚 ${durText(st.night)}` : ''}</span>
              <IRight size={16} />
            </a>
          )
        })}
      </section>

      {outgoing.length > 0 && (
        <section className="sec">
          <h3 className="label">等待对方同意</h3>
          {outgoing.map((r) => (
            <RequestRow key={r.id} p={get(r.id)} id={r.id} kind="out" />
          ))}
        </section>
      )}
    </>
  )
}

function RequestRow({ p, id, kind }: { p: Person | undefined; id: string; kind: 'in' | 'out' }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const act = async (f: () => Promise<void>) => {
    setBusy(true)
    setErr('')
    try {
      await f()
    } catch (e) {
      setErr((e as Error).message)
    }
    setBusy(false)
  }
  return (
    <div className="fr-row">
      <Avatar p={p} size={40} />
      <span className="grow" style={{ minWidth: 0 }}>
        <span className="fr-name ellipsis">{nameOf(p)}</span>
        <span className={'sub ellipsis' + (err ? ' warn' : '')}>{err || (p?.username ? '@' + p.username : '')}</span>
      </span>
      {kind === 'in' ? (
        <>
          <button className="btn ghost sm" disabled={busy} onClick={() => act(() => declineFriend(id))}>
            拒绝
          </button>
          <button className="btn solid sm" disabled={busy} onClick={() => act(() => addFriend(id))}>
            同意
          </button>
        </>
      ) : (
        <button className="btn ghost sm" disabled={busy} onClick={() => act(() => removeFriend(id))}>
          撤回
        </button>
      )}
    </div>
  )
}

function AddFriend() {
  const { session } = useSession()
  const my = session?.user.id ?? ''
  const { profile } = useProfile()
  const s = useSocial()
  const [q, setQ] = useState('')
  const [res, setRes] = useState<Person | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const search = async () => {
    const name = q.trim().replace(/^@/, '').toLowerCase()
    if (!name) return
    setBusy(true)
    setErr('')
    try {
      setRes(await findPerson(name))
    } catch (e) {
      setErr((e as Error).message)
    }
    setBusy(false)
  }

  let action = null
  if (res) {
    const id = res.user_id
    const rel = id === my ? 'me' : s.links.friends.some((f) => f.id === id) ? 'friend' : s.links.outgoing.some((f) => f.id === id) ? 'out' : s.links.incoming.some((f) => f.id === id) ? 'in' : 'none'
    const add = async () => {
      if (!profile?.username) return setErr('先设置一个用户名（点「今天」左上角的头像），对方才认得出你')
      setBusy(true)
      setErr('')
      try {
        await addFriend(id)
      } catch (e) {
        setErr((e as Error).message)
      }
      setBusy(false)
    }
    if (rel === 'me') action = <span className="sub">这是你自己</span>
    else if (rel === 'friend')
      action = (
        <a className="btn ghost sm" href={'#/friends/u/' + id}>
          已是好友
        </a>
      )
    else if (rel === 'out') action = <span className="sub">已发送申请</span>
    else
      action = (
        <button className="btn solid sm" disabled={busy} onClick={add}>
          {rel === 'in' ? '同意' : '加好友'}
        </button>
      )
  }

  return (
    <div className="sec">
      <div className="search-box">
        <ISearch size={18} />
        <input
          placeholder="输入朋友的用户名"
          aria-label="按用户名找朋友"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setRes(undefined)
            setErr('')
          }}
          onKeyDown={(e) => isEnter(e) && search()}
        />
        {q && (
          <button className="link strong" disabled={busy} onClick={search}>
            搜索
          </button>
        )}
      </div>
      {res === null && <p className="hint">没有找到这个用户名，确认一下拼写。</p>}
      {res && (
        <div className="fr-row">
          <Avatar p={res} size={40} />
          <span className="grow" style={{ minWidth: 0 }}>
            <span className="fr-name ellipsis">{nameOf(res)}</span>
            <span className="sub ellipsis">@{res.username}</span>
          </span>
          {action}
        </div>
      )}
      {err && <p className="hint warn">{err}</p>}
    </div>
  )
}

/* ======================= 主页：作息 + 评价 ======================= */

function PersonPage({ id }: { id: string }) {
  const { session } = useSession()
  const my = session?.user.id ?? ''
  const isMe = id === my
  const s = useSocial()
  const get = usePeople([id])
  const p = get(id)
  const friend = s.links.friends.some((f) => f.id === id)
  const now = useNow(60000)
  const today = ymd(new Date(now))
  const r = useSleepRange(today)
  const { days } = r
  const local = useSleeps()

  const from = parseYmd(days[0]).getTime()
  const to = addDays(parseYmd(days[days.length - 1]), 1).getTime()
  const remote = useLoad(() => (isMe || !friend ? Promise.resolve([] as SleepLike[]) : friendSleeps(id, from, to)), [id, from, to, friend])
  const spans: SleepLike[] = useMemo(() => {
    if (isMe) return (local ?? []).filter((x) => !x.deleted && x.end != null)
    return remote.data ?? []
  }, [isMe, local, remote.data])

  const ratings = useLoad(
    () => (isMe || friend ? fetchRatings(id, days[0], days[days.length - 1]) : Promise.resolve([] as Rating[])),
    [id, days[0], days.length, friend],
  )

  const inRange = useMemo(() => {
    const set = new Set(days)
    return spans.filter((x) => set.has(sleepDay(x)))
  }, [spans, days])
  const stats = useMemo(() => dayStats(inRange, days), [inRange, days])
  const sum = useMemo(() => summary(inRange, days), [inRange, days])

  const nights = useMemo(() => {
    const m = new Map<string, SleepLike[]>()
    for (const x of [...inRange].sort((a, b) => a.start - b.start)) m.set(sleepDay(x), [...(m.get(sleepDay(x)) ?? []), x])
    return [...m.entries()].filter(([d]) => d <= today).sort((a, b) => b[0].localeCompare(a[0]))
  }, [inRange, today])

  const [open, setOpen] = useState<Set<string> | null>(null)
  const opened = open ?? new Set(nights.slice(0, 1).map(([d]) => d))
  const toggle = (d: string) => {
    const n = new Set(opened)
    if (n.has(d)) n.delete(d)
    else n.add(d)
    setOpen(n)
  }

  const [err, setErr] = useState('')
  const choose = async (day: string, v: 1 | 2 | 3) => {
    if (!ratings.data) return
    const prev = ratings.data
    const mineNow = prev.find((x) => x.day === day && x.rater_id === my)
    const next = mineNow?.choice === v ? null : v
    const rest = prev.filter((x) => !(x.day === day && x.rater_id === my))
    ratings.set(next == null ? rest : [...rest, { day, rater_id: my, choice: next, updated_at: new Date().toISOString() }])
    setErr('')
    try {
      await rate(id, day, next)
    } catch (e) {
      setErr((e as Error).message)
      ratings.set(prev)
    }
  }

  return (
    <div className="page tight">
      <div>
        <button className="back" onClick={() => back('#/friends/list')}>
          <ILeft size={20} />
          朋友
        </button>
      </div>
      <header className="person-head">
        <Avatar p={p} size={72} />
        <div style={{ minWidth: 0 }}>
          <h1 className="h1 sm ellipsis">{nameOf(p, isMe ? '我' : '某人')}</h1>
          {p?.username && <p className="sub">@{p.username}</p>}
        </div>
      </header>

      {!isMe && !s.ready ? (
        <div className="empty">正在加载……</div>
      ) : !isMe && !friend ? (
        <NotFriend id={id} />
      ) : (
        <>
          <RangeToolbar r={r} />
          {remote.error && <p className="hint warn">{remote.error}</p>}
          <SleepStats sum={sum} />
          <SleepChart stats={stats} today={today} mode={r.mode} />

          <section className="sec">
            <h2 className="label">每晚</h2>
            {err && <p className="hint warn">{err}</p>}
            {ratings.error && <p className="hint warn">{ratings.error}</p>}
            {nights.length === 0 && <div className="empty">{remote.loading && !isMe ? '正在加载……' : '这段时间没有睡眠记录。'}</div>}
            {nights.map(([day, list]) => (
              <NightRow
                key={day}
                day={day}
                list={list}
                ratings={(ratings.data ?? []).filter((x) => x.day === day)}
                open={opened.has(day)}
                onToggle={() => toggle(day)}
                my={my}
                canRate={!isMe && friend}
                onChoose={(v) => choose(day, v)}
              />
            ))}
          </section>

          {!isMe && friend && (
            <section className="sec" style={{ paddingTop: 16 }}>
              <div>
                <ConfirmButton
                  label="删除好友"
                  confirmLabel="再点一次，删除后彼此看不到作息和时刻"
                  onConfirm={async () => {
                    try {
                      await removeFriend(id)
                      go('#/friends/list')
                    } catch (e) {
                      setErr((e as Error).message)
                    }
                  }}
                />
              </div>
            </section>
          )}
        </>
      )}
    </div>
  )
}

function NotFriend({ id }: { id: string }) {
  const s = useSocial()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const out = s.links.outgoing.some((f) => f.id === id)
  const inc = s.links.incoming.some((f) => f.id === id)
  return (
    <div className="sec">
      <div className="empty">你们还不是好友，成为好友后才能看到作息。</div>
      {out ? (
        <p className="hint">已发送好友申请，等对方同意。</p>
      ) : (
        <div>
          <button
            className="btn solid"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await addFriend(id)
              } catch (e) {
                setErr((e as Error).message)
              }
              setBusy(false)
            }}
          >
            {inc ? '同意好友申请' : '加好友'}
          </button>
        </div>
      )}
      {err && <p className="hint warn">{err}</p>}
    </div>
  )
}

function NightRow({
  day,
  list,
  ratings,
  open,
  onToggle,
  my,
  canRate,
  onChoose,
}: {
  day: string
  list: SleepLike[]
  ratings: Rating[]
  open: boolean
  onToggle: () => void
  my: string
  canRate: boolean
  onChoose: (v: 1 | 2 | 3) => void
}) {
  const get = usePeople(ratings.map((x) => x.rater_id))
  const dt = parseYmd(day)
  const nights = list.filter((x) => !isNap(x))
  const naps = list.filter((x) => isNap(x))
  const total = list.reduce((a, x) => a + (x.end! - x.start), 0)
  const mine = ratings.find((x) => x.rater_id === my)?.choice
  const panel = `night-${day}`

  return (
    <div className={'night' + (open ? ' open' : '')}>
      <button className="night-head" onClick={onToggle} aria-expanded={open} aria-controls={panel}>
        <span className="night-date">
          {md(dt)} 周{WD[dt.getDay()]}
        </span>
        <span className="night-time">
          {nights.map((x) => `${hm(x.start)} – ${hm(x.end!)}`).join('，')}
          {naps.length > 0 && <span className="tag-nap">{nights.length ? '+ ' : ''}午睡 {naps.length} 次</span>}
        </span>
        <span className="night-dur">{durText(total)}</span>
        <span className="night-count">{ratings.length ? `${ratings.length} 个评价` : canRate ? '评价' : '没有评价'}</span>
        <IDown size={16} />
      </button>
      {open && (
        <div className="night-body" id={panel}>
          {RATINGS.map((o) => {
            const who = ratings.filter((x) => x.choice === o.v).map((x) => ({ user_id: x.rater_id, ...get(x.rater_id) }))
            if (!canRate && who.length === 0) return null
            const body = (
              <>
                <span className="rate-text">{o.text}</span>
                <AvatarRow people={who} size={24} />
              </>
            )
            return canRate ? (
              <button key={o.v} className={'rate-opt' + (mine === o.v ? ' on' : '')} aria-pressed={mine === o.v} onClick={() => onChoose(o.v)}>
                {body}
              </button>
            ) : (
              <div key={o.v} className="rate-opt static">
                {body}
              </div>
            )
          })}
          {!canRate && ratings.length === 0 && <p className="hint">这一晚还没有人评价。</p>}
        </div>
      )}
    </div>
  )
}

/* ======================= 单条时刻、消息 ======================= */

function PostPage({ id }: { id: string }) {
  const post = useLoad(() => fetchPost(id), [id])
  const now = useNow(60000)
  return (
    <div className="page tight">
      <div>
        <button className="back" onClick={() => back('#/friends')}>
          <ILeft size={20} />
          时刻
        </button>
      </div>
      {post.loading && !post.data && <div className="empty">正在加载……</div>}
      {post.error && <p className="hint warn">{post.error}</p>}
      {!post.loading && post.data === null && <div className="empty">这条时刻不存在，或者已经删除了。</div>}
      {post.data && (
        <div className="feed">
          <PostCard post={post.data} now={now} onChange={(p) => post.set(p)} onDeleted={() => back('#/friends')} />
        </div>
      )}
    </div>
  )
}

function InboxPage() {
  const s = useSocial()
  const { session } = useSession()
  const my = session?.user.id ?? ''
  const get = usePeople(s.inbox.map((i) => i.actor))
  const now = useNow(60000)
  // 进来时记下哪些是新的，然后标记为已读
  const [seenBefore] = useState(s.seenAt)
  useEffect(() => {
    markInboxSeen()
  }, [s.inbox])
  useEffect(() => {
    refreshSocial()
  }, [])

  return (
    <div className="page tight">
      <div>
        <button className="back" onClick={() => back('#/friends')}>
          <ILeft size={20} />
          朋友
        </button>
      </div>
      <h1 className="h1 sm">消息</h1>
      {s.links.incoming.length > 0 && (
        <a className="list-row" href="#/friends/list" style={{ textDecoration: 'none' }}>
          <span>{s.links.incoming.length} 个好友申请</span>
          <IRight size={16} />
        </a>
      )}
      {s.ready && s.inbox.length === 0 && <div className="empty">最近 30 天没有新消息。</div>}
      <div className="inbox">
        {s.inbox.map((i, k) => {
          const p = get(i.actor)
          const name = nameOf(p)
          let text: string
          if (i.kind === 'like') text = '赞了你的时刻'
          else if (i.kind === 'comment') text = `评论了你：${i.body}`
          else if (i.kind === 'reply') text = `回复了你：${i.body}`
          else text = `评价了你 ${i.day ? md(parseYmd(i.day)) : ''} 的睡眠：${ratingText(i.choice ?? 0)}`
          const href = i.kind === 'rating' ? '#/friends/u/' + my : '#/friends/post/' + i.post_id
          return (
            <a key={k} className={'inbox-row' + (i.at > seenBefore ? ' new' : '')} href={href}>
              <Avatar p={p} size={40} />
              <span className="grow" style={{ minWidth: 0 }}>
                <span className="inbox-text">
                  <b>{name}</b> {text}
                </span>
                <span className="sub">{timeAgo(i.at, now)}</span>
              </span>
            </a>
          )
        })}
      </div>
    </div>
  )
}

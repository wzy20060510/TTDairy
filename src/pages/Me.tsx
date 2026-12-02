import { useEffect, useRef, useState } from 'react'
import { LoginSheet, ProfileSheet } from '../components/account'
import { Avatar } from '../components/Avatar'
import { ICheck, ILeft, IUser } from '../components/Icons'
import { ConfirmButton, Seg } from '../components/ui'
import { clearAll, exportAll, importAll, useEvents, useNotes, useSleeps, useTasks } from '../db'
import { hm, useNow, ymd } from '../lib/date'
import { cloudEnabled, useSession } from '../lib/supabase'
import { isNative } from '../lib/native'
import { choosePalette, displayName, useProfile } from '../lib/profile'
import { getScheduledCount, rescheduleReminders, testNotification } from '../lib/reminders'
import { signOutAndClear, syncNow, useSync } from '../lib/sync'
import { hasNewVersion, hasUnread, useUpdates } from '../lib/updates'
import { getPalette, onPaletteChange, PALETTES, setTheme, getTheme, type Palette, type ThemePref } from '../lib/theme'

const SHARE_URL = 'https://wzy20060510.github.io/TTDairy/share/'

export default function Me() {
  const [theme, setT] = useState<ThemePref>(getTheme)
  const [palette, setP] = useState<Palette>(getPalette)
  useEffect(() => onPaletteChange(() => setP(getPalette())), [])
  const [msg, setMsg] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const events = useEvents()
  const tasks = useTasks()
  const sleeps = useSleeps()
  const notes = useNotes()
  const counts = [
    { label: '日程', n: events?.length },
    { label: '待办', n: tasks?.length },
    { label: '作息', n: sleeps?.length },
    { label: '感想', n: notes?.length },
  ]
  const { session } = useSession()

  const doExport = async () => {
    const data = await exportAll()
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `TTDairy-备份-${ymd(new Date())}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
    setMsg('备份文件已生成，看看浏览器的下载列表。')
  }

  const doImport = async (f: File) => {
    try {
      await importAll(JSON.parse(await f.text()))
      setMsg('导入完成。')
    } catch (e) {
      setMsg('导入失败：' + (e as Error).message)
    }
  }

  return (
    <div className="page">
      <div>
        <button className="back" onClick={() => (window.history.length > 1 ? window.history.back() : (window.location.hash = '#/today'))}>
          <ILeft size={20} />
          今天
        </button>
        <h1 className="h1 sm">我的</h1>
      </div>

      <AccountCard />

      <section className="sec">
        <h2 className="label">外观</h2>
        <div className="palettes" role="radiogroup" aria-label="配色">
          {PALETTES.map((p) => (
            <button
              key={p.value}
              role="radio"
              aria-checked={palette === p.value}
              className={'palette' + (palette === p.value ? ' on' : '')}
              onClick={() => choosePalette(p.value)}
            >
              <span className="swatch" style={{ background: p.bg }}>
                <span style={{ background: p.accent }}>{palette === p.value && <ICheck size={14} sw={2.6} />}</span>
              </span>
              {p.label}
            </button>
          ))}
        </div>
        <div style={{ paddingTop: 12 }}>
          <Seg
            label="外观"
            options={[
              { value: 'system', label: '跟随系统' },
              { value: 'light', label: '浅色' },
              { value: 'dark', label: '深色' },
            ]}
            value={theme}
            onChange={(v) => {
              setTheme(v)
              setT(v)
            }}
          />
        </div>
      </section>

      {isNative && <NotifySection />}

      <section className="sec">
        <h2 className="label">数据</h2>
        <div className="counts" style={{ padding: '10px 0 6px' }}>
          {counts.map((c) => (
            <div key={c.label} className="stat">
              <span>{c.label}</span>
              <b>{c.n ?? '—'}</b>
            </div>
          ))}
        </div>
        <button className="list-row" onClick={doExport}>
          <span>
            导出备份
            <span className="sub block">保存成一个 JSON 文件，图片也在里面</span>
          </span>
        </button>
        <button className="list-row" onClick={() => fileRef.current?.click()}>
          <span>
            导入备份
            <span className="sub block">从之前导出的文件恢复，相同的记录会被覆盖</span>
          </span>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) doImport(f)
            e.target.value = ''
          }}
        />
        {msg && (
          <p className="hint" role="status" style={{ paddingTop: 8 }}>
            {msg}
          </p>
        )}
        {!session && (
          <div style={{ paddingTop: 16 }}>
            <ConfirmButton
              label="清空所有数据"
              confirmLabel="再点一次，清空后无法恢复"
              onConfirm={async () => {
                await clearAll()
                setMsg('已清空。')
              }}
            />
          </div>
        )}
      </section>

      <section className="sec">
        <h2 className="label">关于</h2>
        <UpdatesRow />
        <div className="list-row">
          <span>TTDairy</span>
          <span className="sub">{__APP_VERSION__} · {isNative ? '安装包' : '网页版'}</span>
        </div>
        <ShareRow />
      </section>
    </div>
  )
}

/** 「更新公告」入口：有新版本或没看的公告时带红点 */
function UpdatesRow() {
  const upd = useUpdates()
  const fresh = hasNewVersion(upd)
  const unread = hasUnread(upd)
  let sub = '每个版本改了什么'
  if (upd.status === 'needApk') sub = `新版本 ${upd.remote?.version} 需要下载新安装包`
  else if (upd.status === 'ready') sub = `新版本 ${upd.remote?.version} 已下载好，下次打开时自动换上`
  else if (fresh) sub = `发现新版本 ${upd.remote?.version}，正在后台下载`
  else if (unread) sub = '有新的公告'
  return (
    <a className="list-row" href="#/me/updates" style={{ textDecoration: 'none', color: 'inherit' }}>
      <span>
        更新公告
        {(fresh || unread) && <span className="dot inline" aria-label="有新内容" />}
        <span className="sub block">{sub}</span>
      </span>
    </a>
  )
}

/** 复制文字到剪贴板；新接口不能用时（老系统、安装包的网页组件）退回老办法 */
async function copyText(text: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    /* 换老办法再试 */
  }
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px'
  document.body.appendChild(ta)
  ta.select()
  ta.setSelectionRange(0, text.length) // iPhone 要这句才选得中
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  ta.remove()
  return ok
}

/** 分享给朋友：点了直接把安装说明页的链接复制到剪贴板 */
function ShareRow() {
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null)
  useEffect(() => {
    if (copied !== 'ok') return
    const t = setTimeout(() => setCopied(null), 4000)
    return () => clearTimeout(t)
  }, [copied])
  return (
    <>
      <button className="list-row" onClick={async () => setCopied((await copyText(SHARE_URL)) ? 'ok' : 'fail')}>
        <span>
          分享给朋友
          <span className="sub block" role="status">
            {copied === 'ok'
              ? '链接已复制，粘贴发给朋友就行'
              : '复制安装说明页的链接，iPhone、鸿蒙 / 安卓、电脑的装法都在里面'}
          </span>
        </span>
        {copied === 'ok' && <ICheck size={18} sw={2.2} />}
      </button>
      {copied === 'fail' && (
        <p className="hint" style={{ paddingTop: 8, userSelect: 'text', WebkitUserSelect: 'text' }}>
          没能自动复制，长按下面的链接手动复制：
          <br />
          <span style={{ color: 'var(--ink)', overflowWrap: 'anywhere' }}>{SHARE_URL}</span>
        </p>
      )}
    </>
  )
}

const ago = (t: number, now: number) => {
  const m = Math.floor((now - t) / 60000)
  if (m < 1) return '刚刚'
  if (m < 60) return `${m} 分钟前`
  return hm(t)
}

function AccountCard() {
  const { session, ready } = useSession()
  const sync = useSync()
  const now = useNow(30000)
  const [login, setLogin] = useState(false)
  const [editing, setEditing] = useState(false)
  const { profile } = useProfile()

  if (!cloudEnabled) {
    return (
      <section className="me-card">
        <span className="avatar">
          <IUser size={26} />
        </span>
        <div>
          <div className="me-name">本地模式</div>
          <p className="hint">还没有配置云端。数据只存在这台设备的浏览器里，换浏览器或清除网站数据会丢失，记得定期导出备份。</p>
        </div>
      </section>
    )
  }
  if (!ready) return <section className="me-card" style={{ minHeight: 56 }} />

  if (!session) {
    return (
      <section className="me-card">
        <span className="avatar">
          <IUser size={26} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="me-name">未登录</div>
          <p className="hint">登录后数据会同步到云端，换设备、换浏览器都不会丢。</p>
        </div>
        <button className="btn solid sm" onClick={() => setLogin(true)}>
          登录
        </button>
        {login && <LoginSheet onClose={() => setLogin(false)} />}
      </section>
    )
  }

  const email = session.user.email ?? ''
  const name = displayName(profile, email)
  let status: string
  if (sync.state === 'syncing') status = '正在同步……'
  else if (sync.state === 'error') status = '同步出错：' + sync.error
  else if (sync.state === 'offline') status = '离线中，联网后会自动同步'
  else status = sync.lastAt ? `已同步 · ${ago(sync.lastAt, now)}` : '等待同步'
  if (sync.pending > 0 && sync.state !== 'syncing') status += ` · ${sync.pending} 条待上传`

  return (
    <section className="sec">
      <button className="me-card me-card-btn" onClick={() => setEditing(true)} aria-label="编辑个人资料">
        <Avatar p={{ ...profile, nickname: name }} size={56} />
        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span className="me-name ellipsis">{name}</span>
          <span className="hint ellipsis">{profile?.username ? `@${profile.username} · ${email}` : email}</span>
        </span>
        <span className="sub">编辑</span>
      </button>
      {profile && !profile.username && (
        <button className="notice" style={{ marginTop: 12, textAlign: 'left', width: '100%' }} onClick={() => setEditing(true)}>
          <p>
            <b>设置一个用户名</b>
            <br />
            以后朋友可以搜它加你，昵称和生日也可以一起填。
          </p>
        </button>
      )}
      <p className={'hint' + (sync.state === 'error' ? ' warn' : '')} role="status" style={{ paddingTop: 12 }}>
        {status}
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 8 }}>
        {/* 平时全自动同步；出错时会自己重试，这里给一个马上重试的按钮 */}
        {sync.state === 'error' && (
          <button className="btn sm ghost" onClick={() => syncNow()}>
            马上重试
          </button>
        )}
        <ConfirmButton
          label="退出登录"
          confirmLabel={sync.pending > 0 ? `还有 ${sync.pending} 条没上传，仍要退出？` : '再点一次退出（会清空本机数据）'}
          onConfirm={() => signOutAndClear()}
        />
      </div>
      {editing && <ProfileSheet profile={profile} email={email} onClose={() => setEditing(false)} />}
    </section>
  )
}

function NotifySection() {
  const [count, setCount] = useState<number | null>(null)
  const [msg, setMsg] = useState('')
  const refresh = async () => {
    await rescheduleReminders()
    setCount(getScheduledCount())
  }
  useEffect(() => {
    refresh()
  }, [])
  return (
    <section className="sec">
      <h2 className="label">通知提醒</h2>
      <div className="list-row">
        <span>
          已安排的提醒
          <span className="sub block">设了提醒的日程和待办，未来 14 天内到时间会发通知</span>
        </span>
        <span className="sub">{count ?? '—'} 个</span>
      </div>
      <button
        className="list-row"
        onClick={async () => {
          const ok = await testNotification()
          setMsg(ok ? '5 秒后会弹出一条测试通知。' : '没有通知权限：到手机的 设置 → 应用和服务 → 应用管理 → TTDairy → 通知管理 里打开。')
          refresh()
        }}
      >
        <span>
          发一条测试通知
          <span className="sub block">鸿蒙如果收不到后台通知，把 TTDairy 的“应用启动管理”改成手动，允许自启动和后台活动</span>
        </span>
      </button>
      {msg && (
        <p className="hint" role="status" style={{ paddingTop: 8 }}>
          {msg}
        </p>
      )}
    </section>
  )
}

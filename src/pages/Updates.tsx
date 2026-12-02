import { useEffect } from 'react'
import { ILeft } from '../components/Icons'
import { cmpVer } from '../lib/changelog'
import { isNative } from '../lib/native'
import { allReleases, applyNow, checkUpdates, hasNewVersion, markSeen, useUpdates } from '../lib/updates'

/** 我的 → 更新公告 */
export default function Updates() {
  const upd = useUpdates()
  const releases = allReleases(upd)
  const remoteVer = upd.remote?.version

  // 打开就算看过了；顺便检查一下有没有新版本
  useEffect(() => {
    void checkUpdates(true)
  }, [])
  useEffect(() => {
    markSeen()
  }, [upd.remote])

  let status: string
  let action: React.ReactNode = null
  if (upd.status === 'needApk') {
    status = `新版本 ${remoteVer} 改动了 App 本身，需要下载新安装包。下载后点安装，会直接覆盖旧版，数据不会丢。`
    const [fast, ...rest] = upd.remote?.apk ?? []
    action = (
      <>
        <button className="btn solid sm" onClick={() => openExternal(fast)}>
          下载新安装包
        </button>
        {rest.length > 0 && (
          <button className="text-btn" onClick={() => openExternal(rest[rest.length - 1])}>
            下载不动？换个地址
          </button>
        )}
      </>
    )
  } else if (upd.status === 'ready') {
    status = `新版本 ${remoteVer} 已经下载好，下次打开 App 时会自动换上。`
    action = (
      <button className="btn solid sm" onClick={() => applyNow()}>
        立即重启更新
      </button>
    )
  } else if (hasNewVersion(upd) && upd.status !== 'error') {
    status = `发现新版本 ${remoteVer}，正在后台下载……`
  } else if (upd.status === 'checking' || upd.status === 'idle') {
    status = '正在检查更新……'
  } else if (upd.status === 'error') {
    status = `检查更新失败（${upd.error}），过一会儿会自动再试。`
    action = (
      <button className="btn sm ghost" onClick={() => checkUpdates(true)}>
        重试
      </button>
    )
  } else {
    status = `已是最新版本 ${__APP_VERSION__}。`
    action = (
      <button className="btn sm ghost" onClick={() => checkUpdates(true)}>
        检查更新
      </button>
    )
  }

  return (
    <div className="page">
      <div>
        <button className="back" onClick={() => (window.history.length > 1 ? window.history.back() : (window.location.hash = '#/me'))}>
          <ILeft size={20} />
          我的
        </button>
        <h1 className="h1 sm">更新公告</h1>
      </div>

      <section className="sec">
        <p className="hint" style={{ margin: 0 }}>
          正在用 {__APP_VERSION__} · {isNative ? `安装包${upd.native ? ` ${upd.native}` : ''}` : '网页版'}
        </p>
        <p role="status" style={{ margin: '6px 0 0', fontSize: 15, lineHeight: 1.5 }}>
          {status}
        </p>
        {action && <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', paddingTop: 10 }}>{action}</div>}
      </section>

      <section className="sec" style={{ gap: 12 }}>
        {releases.map((r) => {
          const notYet = !r.summary && cmpVer(r.version, __APP_VERSION__) > 0
          return (
            <article key={r.version} className="upd-card">
              <div className="upd-ver">
                <b>{r.summary ? `更早的版本（${r.version}）` : r.version}</b>
                <span>{r.date}</span>
                {notYet && <span className="upd-new">还没装上</span>}
              </div>
              <ul className="upd-items">
                {r.items.map((it, i) => (
                  <li key={i}>{it}</li>
                ))}
              </ul>
            </article>
          )
        })}
      </section>
    </div>
  )
}

/** 安装包里：交给系统浏览器打开（安装包下载要在浏览器里进行）；网页版：新标签页 */
function openExternal(url?: string) {
  if (!url) return
  if (isNative) window.location.href = url
  else window.open(url, '_blank', 'noopener')
}

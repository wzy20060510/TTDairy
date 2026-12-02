import { useEffect, useState } from 'react'
import { MergeDialog } from './components/account'
import { ICalendar, IList, IPen, IUsers } from './components/Icons'
import { SideMe } from './components/MeLink'
import Today from './pages/Today'
import Record from './pages/Record'
import Notes from './pages/Notes'
import Me from './pages/Me'
import Updates from './pages/Updates'
import Friends from './pages/Friends'
import { badgeCount, useSocial } from './lib/social'

function useHash() {
  const get = () => window.location.hash || '#/today'
  const [hash, setHash] = useState(get)
  useEffect(() => {
    const f = () => {
      setHash(get())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  return hash
}

const NAV = [
  { key: 'today', href: '#/today', label: '今天', Icon: ICalendar },
  { key: 'record', href: '#/record', label: '记录', Icon: IList },
  { key: 'notes', href: '#/notes', label: '感想', Icon: IPen },
  { key: 'friends', href: '#/friends', label: '朋友', Icon: IUsers },
]

export default function App() {
  const hash = useHash()
  const [top, sub, arg] = hash.replace(/^#\/?/, '').split('/')
  const badge = badgeCount(useSocial())

  let page
  if (top === 'record') page = <Record sub={sub} />
  else if (top === 'notes') page = <Notes id={sub} />
  else if (top === 'friends') page = <Friends sub={sub} arg={arg} />
  else if (top === 'me') page = sub === 'updates' ? <Updates /> : <Me />
  else page = <Today />

  // “我的”不在底栏里（入口是今天页左上角的头像），在“我的”时底栏不高亮
  const active = top === 'me' ? 'me' : NAV.some((n) => n.key === top) ? top : 'today'

  return (
    <div className="app">
      <nav className="sidebar" aria-label="主导航">
        <div className="brand">TTDairy</div>
        {NAV.map(({ key, href, label, Icon }) => (
          <a key={key} href={href} className="side-link" aria-current={active === key ? 'page' : undefined}>
            <Icon size={20} sw={active === key ? 2 : 1.8} />
            {label}
            {key === 'friends' && badge > 0 && <span className="badge">{badge > 99 ? '99+' : badge}</span>}
          </a>
        ))}
        <span className="grow" />
        <SideMe active={active === 'me'} />
      </nav>
      <main className="main">{page}</main>
      <nav className="tabbar" aria-label="主导航">
        {NAV.map(({ key, href, label, Icon }) => (
          <a key={key} href={href} className="tab" aria-current={active === key ? 'page' : undefined}>
            <span className="tab-ic">
              <Icon size={22} sw={active === key ? 2 : 1.8} />
              {key === 'friends' && badge > 0 && <span className="dot" aria-label={`${badge} 条新消息`} />}
            </span>
            {label}
          </a>
        ))}
      </nav>
      <MergeDialog />
    </div>
  )
}

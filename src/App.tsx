import { useEffect, useState } from 'react'
import { MergeDialog } from './components/account'
import { ICalendar, IList, IPen, IUser } from './components/Icons'
import Today from './pages/Today'
import Record from './pages/Record'
import Notes from './pages/Notes'
import Me from './pages/Me'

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
  { key: 'me', href: '#/me', label: '我的', Icon: IUser },
]

export default function App() {
  const hash = useHash()
  const [top, sub] = hash.replace(/^#\/?/, '').split('/')

  let page
  if (top === 'record') page = <Record sub={sub} />
  else if (top === 'notes') page = <Notes id={sub} />
  else if (top === 'me') page = <Me />
  else page = <Today />

  const active = NAV.some((n) => n.key === top) ? top : 'today'

  return (
    <div className="app">
      <nav className="sidebar" aria-label="主导航">
        <div className="brand">TTDairy</div>
        {NAV.map(({ key, href, label, Icon }) => (
          <a key={key} href={href} className="side-link" aria-current={active === key ? 'page' : undefined}>
            <Icon size={20} sw={active === key ? 2 : 1.8} />
            {label}
          </a>
        ))}
      </nav>
      <main className="main">{page}</main>
      <nav className="tabbar" aria-label="主导航">
        {NAV.map(({ key, href, label, Icon }) => (
          <a key={key} href={href} className="tab" aria-current={active === key ? 'page' : undefined}>
            <Icon size={22} sw={active === key ? 2 : 1.8} />
            {label}
          </a>
        ))}
      </nav>
      <MergeDialog />
    </div>
  )
}

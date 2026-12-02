import { displayName, useProfile } from '../lib/profile'
import { cloudEnabled, useSession } from '../lib/supabase'
import { useSync } from '../lib/sync'
import { hasNewVersion, hasUnread, useUpdates } from '../lib/updates'
import { Avatar } from './Avatar'
import { IUser } from './Icons'

/** 有事要看一眼“我的”时（有新版本或没看的更新公告、同步出错、还没设用户名），头像上出红点 */
function useMeAlert() {
  const { session } = useSession()
  const { profile } = useProfile()
  const sync = useSync()
  const upd = useUpdates()
  if (hasNewVersion(upd)) return '有新版本'
  if (hasUnread(upd)) return '有新的更新公告'
  if (!session) return null
  if (sync.state === 'error') return '同步出错'
  if (profile && !profile.username) return '还没设置用户名'
  return null
}

function MeAvatar({ size }: { size: number }) {
  const { session } = useSession()
  const { profile } = useProfile()
  if (!cloudEnabled || !session)
    return (
      <span className="av" style={{ width: size, height: size }} aria-hidden="true">
        <IUser size={Math.round(size * 0.5)} />
      </span>
    )
  return <Avatar p={{ ...profile, nickname: displayName(profile, session.user.email) }} size={size} />
}

/** “今天”左上角的头像：点了进“我的” */
export function MeButton({ size = 44 }: { size?: number }) {
  const alert = useMeAlert()
  return (
    <a className="me-btn" href="#/me" aria-label={'我的' + (alert ? `（${alert}）` : '')}>
      <MeAvatar size={size} />
      {alert && <span className="dot" aria-hidden="true" />}
    </a>
  )
}

/** 宽屏侧栏最下面：头像 + 名字 */
export function SideMe({ active }: { active: boolean }) {
  const { session } = useSession()
  const { profile } = useProfile()
  const alert = useMeAlert()
  const name = session ? displayName(profile, session.user.email) : '我的'
  return (
    <a className="side-me" href="#/me" aria-current={active ? 'page' : undefined}>
      <span className="me-btn">
        <MeAvatar size={32} />
        {alert && <span className="dot" aria-hidden="true" />}
      </span>
      <span className="ellipsis">{name}</span>
      {alert && <span className="sr-only">（{alert}）</span>}
    </a>
  )
}

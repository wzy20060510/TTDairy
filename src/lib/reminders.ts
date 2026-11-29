import { LocalNotifications } from '@capacitor/local-notifications'
import { db, localChange, remoteChange } from '../db'
import { addDays, parseYmd, toMin, ymd } from './date'
import { occursOn } from './recur'

/**
 * 安装包里的提醒：把未来 14 天内要提醒的日程和待办交给系统定时通知。
 * 每次数据变化都全部重排一遍（数量不多，简单可靠）。
 */
const DAYS = 14
const MAX = 60 // 系统对定时通知数量有限制，只排最近的 60 个

export interface Reminder {
  id: number
  title: string
  body: string
  at: number
}

/** 通知 id 必须是 32 位整数，用记录 id 算一个稳定的数 */
function hashId(s: string) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0
  return (Math.abs(h) % 2000000000) + 1
}

const leadText = (m: number) => (m === 0 ? '现在开始' : m >= 60 ? `${m / 60} 小时后开始` : `${m} 分钟后开始`)

export async function collectReminders(now = Date.now()): Promise<Reminder[]> {
  const events = (await db.events.toArray()).filter((e) => !e.deleted && e.remind != null)
  const tasks = (await db.tasks.toArray()).filter((t) => !t.deleted && !t.done && t.remindAt)
  const list: Reminder[] = []

  for (let i = 0; i < DAYS; i++) {
    const day = ymd(addDays(new Date(now), i))
    for (const ev of events) {
      if (!occursOn(ev, day)) continue
      const at = parseYmd(day).getTime() + (toMin(ev.start) - (ev.remind ?? 0)) * 60000
      if (at <= now) continue
      list.push({
        id: hashId(ev.id + day),
        title: ev.title,
        body: [`${ev.start}–${ev.end}`, ev.place, leadText(ev.remind ?? 0)].filter(Boolean).join(' · '),
        at,
      })
    }
  }
  for (const t of tasks) {
    const at = new Date(t.remindAt!).getTime()
    if (at > now) list.push({ id: hashId(t.id), title: '待办：' + t.title, body: t.due ? `截止 ${t.due}` : '到时间了', at })
  }
  return list.sort((a, b) => a.at - b.at).slice(0, MAX)
}

/** 没授权就申请；拒绝了返回 false */
export async function ensurePermission() {
  const p = await LocalNotifications.checkPermissions()
  if (p.display === 'granted') return true
  if (p.display === 'denied') return false
  return (await LocalNotifications.requestPermissions()).display === 'granted'
}

let scheduledCount = 0
export const getScheduledCount = () => scheduledCount

export async function rescheduleReminders() {
  try {
    const list = await collectReminders()
    const pending = await LocalNotifications.getPending()
    if (pending.notifications.length) {
      await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) })
    }
    scheduledCount = 0
    if (!list.length || !(await ensurePermission())) return
    await LocalNotifications.schedule({
      notifications: list.map((r) => ({
        id: r.id,
        title: r.title,
        body: r.body,
        schedule: { at: new Date(r.at), allowWhileIdle: true },
      })),
    })
    scheduledCount = list.length
  } catch (e) {
    console.warn('安排提醒失败', e)
  }
}

/** 发一条 5 秒后的测试通知，用来确认手机允许这个 App 发通知 */
export async function testNotification() {
  if (!(await ensurePermission())) return false
  await LocalNotifications.schedule({
    notifications: [
      {
        id: 1,
        title: 'TTDairy 测试通知',
        body: '能看到这条，说明日程和待办的提醒可以正常弹出。',
        schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true },
      },
    ],
  })
  return true
}

let timer: ReturnType<typeof setTimeout> | undefined
const soon = () => {
  clearTimeout(timer)
  timer = setTimeout(rescheduleReminders, 2000)
}

export function startReminders() {
  rescheduleReminders()
  localChange.addEventListener('change', soon)
  remoteChange.addEventListener('change', soon)
  // 回到前台时重排一次，让 14 天的窗口往前滚
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') soon()
  })
}

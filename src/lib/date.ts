import { useEffect, useState } from 'react'

export const pad = (n: number) => String(n).padStart(2, '0')

/** 本地日期 → 'YYYY-MM-DD' */
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export const parseYmd = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export const addDays = (d: Date, n: number) => {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())

/** 周一为一周第一天 */
export const startOfWeek = (d: Date) => {
  const x = startOfDay(d)
  return addDays(x, -((x.getDay() + 6) % 7))
}

export const WD = ['日', '一', '二', '三', '四', '五', '六']
export const weekdayName = (d: Date) => '星期' + WD[d.getDay()]
export const md = (d: Date) => `${d.getMonth() + 1}月${d.getDate()}日`

export const hm = (t: number | Date) => {
  const d = new Date(t)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export const toMin = (s: string) => {
  const [h, m] = s.split(':').map(Number)
  return h * 60 + m
}

export const fromMin = (m: number) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`

/** 7 小时 25 分 */
export const durText = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60000))
  const h = Math.floor(m / 60)
  const r = m % 60
  if (!h) return `${r} 分钟`
  return r ? `${h} 小时 ${r} 分` : `${h} 小时`
}

/** 7:25 */
export const durShort = (ms: number) => {
  const m = Math.max(0, Math.floor(ms / 60000))
  return `${Math.floor(m / 60)}:${pad(m % 60)}`
}

export const dayDiff = (a: string, b: string) =>
  Math.round((parseYmd(a).getTime() - parseYmd(b).getTime()) / 86400000)

/** 截止日相对今天的说法 */
export const relDue = (due: string, today: string) => {
  const d = dayDiff(due, today)
  if (d === 0) return '今天'
  if (d === 1) return '明天'
  if (d === 2) return '后天'
  if (d === -1) return '昨天'
  if (d < -1) return `过期 ${-d} 天`
  const dt = parseYmd(due)
  if (d < 7) return '周' + WD[dt.getDay()]
  const t = parseYmd(today)
  return dt.getFullYear() === t.getFullYear() ? md(dt) : `${dt.getFullYear()}年${md(dt)}`
}

/** datetime-local 输入框的值 */
export const toLocalInput = (t: number) => `${ymd(new Date(t))}T${hm(t)}`
export const fromLocalInput = (s: string) => new Date(s).getTime()

/** 每隔一段时间刷新一次“现在” */
export function useNow(interval = 30000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), interval)
    return () => clearInterval(t)
  }, [interval])
  return now
}

export function useMedia(query: string) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const f = () => setMatch(mq.matches)
    mq.addEventListener('change', f)
    return () => mq.removeEventListener('change', f)
  }, [query])
  return match
}

/** 下一个整半点，用作新建日程的默认开始时间 */
export const nextHalfHour = () => {
  const d = new Date()
  const m = d.getHours() * 60 + d.getMinutes()
  return Math.min(Math.ceil((m + 1) / 30) * 30, 23 * 60)
}

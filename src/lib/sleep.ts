import type { Sleep } from '../db'
import { fromMin, ymd } from './date'

/** 10:00–19:00 之间开始的睡眠算午睡 */
export const isNap = (s: Pick<Sleep, 'start'>) => {
  const h = new Date(s.start).getHours()
  return h >= 10 && h < 19
}

/** 只要开始和结束时间就能统计（好友的作息也是这样） */
export type SleepLike = Pick<Sleep, 'start' | 'end'>

/** 一段睡眠记在醒来的那天 */
export const sleepDay = (s: SleepLike) => ymd(new Date(s.end ?? s.start))

export interface DayStat {
  day: string
  night: number // ms
  nap: number // ms
}

export function dayStats(sleeps: SleepLike[], days: string[]): DayStat[] {
  const map = new Map<string, DayStat>(days.map((d) => [d, { day: d, night: 0, nap: 0 }]))
  for (const s of sleeps) {
    if (s.end == null) continue
    const st = map.get(sleepDay(s))
    if (!st) continue
    if (isNap(s)) st.nap += s.end - s.start
    else st.night += s.end - s.start
  }
  return days.map((d) => map.get(d)!)
}

/** 以傍晚 18:00 为轴求平均时刻，避免 23:50 和 00:10 平均成中午 */
function avgClock(times: number[]) {
  if (!times.length) return null
  const pivot = 18 * 60
  const shifted = times.map((t) => {
    const d = new Date(t)
    const m = d.getHours() * 60 + d.getMinutes()
    return (m - pivot + 1440) % 1440
  })
  const avg = Math.round(shifted.reduce((a, b) => a + b, 0) / shifted.length)
  return fromMin((avg + pivot) % 1440)
}

export function summary(sleeps: SleepLike[], days: string[]) {
  const set = new Set(days)
  const done = sleeps.filter((s) => s.end != null && set.has(sleepDay(s)))
  const nights = done.filter((s) => !isNap(s))
  const naps = done.filter((s) => isNap(s))
  const nightDays = new Set(nights.map(sleepDay))
  const totalNight = nights.reduce((a, s) => a + (s.end! - s.start), 0)
  return {
    avgNight: nightDays.size ? totalNight / nightDays.size : null,
    avgBed: avgClock(nights.map((s) => s.start)),
    avgWake: avgClock(nights.map((s) => s.end!)),
    naps: naps.length,
  }
}

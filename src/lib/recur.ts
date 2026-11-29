import type { EventItem } from '../db'
import { parseYmd, toMin } from './date'

/** 某条日程在某天是否发生（展开重复规则） */
export function occursOn(ev: EventItem, day: string): boolean {
  if (day < ev.date) return false
  if (ev.until && day > ev.until) return false
  if (ev.exdates?.includes(day)) return false
  switch (ev.repeat) {
    case 'none':
      return day === ev.date
    case 'daily':
      return true
    case 'weekly':
      return parseYmd(day).getDay() === parseYmd(ev.date).getDay()
    case 'monthly':
      return parseYmd(day).getDate() === parseYmd(ev.date).getDate()
  }
}

export const eventsOn = (evs: EventItem[], day: string) =>
  evs.filter((e) => occursOn(e, day)).sort((a, b) => a.start.localeCompare(b.start))

export interface Placed {
  ev: EventItem
  s: number
  e: number
  col: number
  cols: number
}

/** 时间轴里重叠的日程并排显示 */
export function layoutDay(evs: EventItem[]): Placed[] {
  const items: Placed[] = evs
    .map((ev) => {
      const s = toMin(ev.start)
      return { ev, s, e: Math.max(toMin(ev.end), s + 20), col: 0, cols: 1 }
    })
    .sort((a, b) => a.s - b.s || b.e - a.e)

  let cluster: Placed[] = []
  let clusterEnd = -1
  const flush = () => {
    const n = Math.max(...cluster.map((c) => c.col)) + 1
    cluster.forEach((c) => (c.cols = n))
    cluster = []
    clusterEnd = -1
  }
  for (const it of items) {
    if (cluster.length && it.s >= clusterEnd) flush()
    const used = new Set(cluster.filter((c) => c.e > it.s).map((c) => c.col))
    let col = 0
    while (used.has(col)) col++
    it.col = col
    cluster.push(it)
    clusterEnd = Math.max(clusterEnd, it.e)
  }
  if (cluster.length) flush()
  return items
}

export const REPEAT_LABEL: Record<EventItem['repeat'], string> = {
  none: '不重复',
  daily: '每天',
  weekly: '每周',
  monthly: '每月',
}

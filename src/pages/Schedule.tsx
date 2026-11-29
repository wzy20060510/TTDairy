import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ILeft, IRight } from '../components/Icons'
import { TaskRow } from '../components/rows'
import { useSheet } from '../components/sheets'
import { Seg } from '../components/ui'
import { useEvents, useTasks, type EventItem, type Task } from '../db'
import { addDays, fromMin, md, pad, parseYmd, startOfWeek, useNow, WD, weekdayName, ymd } from '../lib/date'
import { eventsOn, layoutDay } from '../lib/recur'

type View = 'day' | 'week' | 'month'
const VKEY = 'ttd-sched-view'
const HOUR = 48 // 与 CSS 里的 --hour 一致

function initialView(): View {
  try {
    const v = localStorage.getItem(VKEY)
    if (v === 'day' || v === 'week' || v === 'month') return v
  } catch {
    /* ignore */
  }
  return window.matchMedia('(min-width: 900px)').matches ? 'week' : 'day'
}

export default function Schedule() {
  const now = useNow(60000)
  const nowD = new Date(now)
  const today = ymd(nowD)
  const nowMin = nowD.getHours() * 60 + nowD.getMinutes()
  const [view, setView] = useState<View>(initialView)
  const [anchor, setAnchor] = useState(today)
  const events = useEvents() ?? []
  const tasks = useTasks() ?? []
  const { open, node } = useSheet()

  const a = parseYmd(anchor)
  const changeView = (v: View) => {
    setView(v)
    try {
      localStorage.setItem(VKEY, v)
    } catch {
      /* ignore */
    }
  }

  const step = (dir: 1 | -1) => {
    if (view === 'day') setAnchor(ymd(addDays(a, dir)))
    else if (view === 'week') setAnchor(ymd(addDays(a, 7 * dir)))
    else setAnchor(ymd(new Date(a.getFullYear(), a.getMonth() + dir, 1)))
  }

  const days = view === 'day' ? [anchor] : view === 'week' ? Array.from({ length: 7 }, (_, i) => ymd(addDays(startOfWeek(a), i))) : []

  let label: string
  let hasToday: boolean
  if (view === 'day') {
    label = `${md(a)} 周${WD[a.getDay()]}`
    hasToday = anchor === today
  } else if (view === 'week') {
    const s = parseYmd(days[0])
    const e = parseYmd(days[6])
    label = `${md(s)} – ${s.getMonth() === e.getMonth() ? e.getDate() + '日' : md(e)}`
    hasToday = days.includes(today)
  } else {
    label = `${a.getFullYear()}年${a.getMonth() + 1}月`
    hasToday = a.getFullYear() === nowD.getFullYear() && a.getMonth() === nowD.getMonth()
  }

  const openEvent = (ev: EventItem, day: string) => open({ kind: 'event', props: { event: ev, occurrence: day } })
  const openTask = (t: Task) => open({ kind: 'task', task: t })
  const newAt = (day: string, hour?: number) =>
    open({
      kind: 'event',
      props: {
        defaults:
          hour == null ? { date: day } : { date: day, start: fromMin(hour * 60), end: fromMin(Math.min(hour * 60 + 60, 23 * 60 + 59)) },
      },
    })

  return (
    <>
      <div className="toolbar">
        <Seg
          size="sm"
          label="视图"
          options={[
            { value: 'day', label: '日' },
            { value: 'week', label: '周' },
            { value: 'month', label: '月' },
          ]}
          value={view}
          onChange={changeView}
        />
        <span className="grow" />
        {!hasToday && (
          <button className="btn ghost sm" onClick={() => setAnchor(today)}>
            今天
          </button>
        )}
        <div className="navgrp">
          <button className="icon-btn" aria-label="上一段" onClick={() => step(-1)}>
            <ILeft size={18} />
          </button>
          <span className="nav-label">{label}</span>
          <button className="icon-btn" aria-label="下一段" onClick={() => step(1)}>
            <IRight size={18} />
          </button>
        </div>
      </div>

      {view === 'month' ? (
        <MonthView
          anchor={anchor}
          today={today}
          events={events}
          tasks={tasks}
          onPick={setAnchor}
          onEvent={openEvent}
          onTask={openTask}
          onAdd={(d) => newAt(d)}
        />
      ) : (
        <TimeGrid
          key={view}
          days={days}
          today={today}
          nowMin={nowMin}
          events={events}
          tasks={tasks}
          onEvent={openEvent}
          onTask={openTask}
          onSlot={newAt}
        />
      )}
      {node}
    </>
  )
}

/* ---------------- 日 / 周：时间轴 ---------------- */

function TimeGrid({
  days,
  today,
  nowMin,
  events,
  tasks,
  onEvent,
  onTask,
  onSlot,
}: {
  days: string[]
  today: string
  nowMin: number
  events: EventItem[]
  tasks: Task[]
  onEvent: (ev: EventItem, day: string) => void
  onTask: (t: Task) => void
  onSlot: (day: string, hour: number) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // 默认滚到早上 7 点
    if (ref.current) ref.current.scrollTop = 7 * HOUR - 8
  }, [])

  const style = { '--n': days.length } as CSSProperties
  return (
    <div className="tg" style={style}>
      {days.length > 1 && (
        <div className="tg-row">
          <span />
          {days.map((d) => {
            const dt = parseYmd(d)
            return (
              <div key={d} className={'tg-dayhead' + (d === today ? ' today' : '')}>
                <span>{WD[dt.getDay()]}</span>
                <b>{dt.getDate()}</b>
              </div>
            )
          })}
        </div>
      )}
      <div className="tg-row tg-allday">
        <div className="gut">待办</div>
        {days.map((d) => (
          <div key={d} className="cell">
            {tasks
              .filter((t) => t.due === d)
              .map((t) => (
                <button key={t.id} className={'chip-task' + (t.done ? ' done' : '')} onClick={() => onTask(t)} title={t.title}>
                  {t.title}
                </button>
              ))}
          </div>
        ))}
      </div>
      <div className="tg-scroll" ref={ref}>
        <div className="tg-row tg-body">
          <div className="tg-gut">
            {Array.from({ length: 23 }, (_, i) => i + 1).map((h) => (
              <span key={h} style={{ top: h * HOUR }}>
                {pad(h)}:00
              </span>
            ))}
          </div>
          {days.map((d) => (
            <DayCol key={d} day={d} today={today} nowMin={nowMin} events={events} onEvent={onEvent} onSlot={onSlot} />
          ))}
        </div>
      </div>
    </div>
  )
}

function DayCol({
  day,
  today,
  nowMin,
  events,
  onEvent,
  onSlot,
}: {
  day: string
  today: string
  nowMin: number
  events: EventItem[]
  onEvent: (ev: EventItem, day: string) => void
  onSlot: (day: string, hour: number) => void
}) {
  const placed = useMemo(() => layoutDay(eventsOn(events, day)), [events, day])
  return (
    <div
      className="tg-col"
      onClick={(e) => {
        if (e.target !== e.currentTarget) return
        const r = e.currentTarget.getBoundingClientRect()
        const hour = Math.min(23, Math.max(0, Math.floor((e.clientY - r.top) / HOUR)))
        onSlot(day, hour)
      }}
    >
      {placed.map((p) => {
        const past = day < today || (day === today && p.e <= nowMin)
        const isNow = day === today && p.s <= nowMin && nowMin < p.e
        const h = ((p.e - p.s) / 60) * HOUR
        return (
          <button
            key={p.ev.id}
            className={'ev-block' + (isNow ? ' now' : past ? ' past' : '')}
            style={{
              top: (p.s / 60) * HOUR + 1,
              height: h - 2,
              left: `calc(${(p.col / p.cols) * 100}% + 2px)`,
              width: `calc(${100 / p.cols}% - 4px)`,
            }}
            title={`${p.ev.start}–${p.ev.end} ${p.ev.title}${p.ev.place ? ' · ' + p.ev.place : ''}`}
            onClick={() => onEvent(p.ev, day)}
          >
            <b>{p.ev.title}</b>
            {h > 36 && (
              <span>
                {p.ev.start}–{p.ev.end}
                {p.ev.place && h > 60 ? ' · ' + p.ev.place : ''}
              </span>
            )}
          </button>
        )
      })}
      {day === today && <div className="now-line" style={{ top: (nowMin / 60) * HOUR }} />}
    </div>
  )
}

/* ---------------- 月 ---------------- */

function MonthView({
  anchor,
  today,
  events,
  tasks,
  onPick,
  onEvent,
  onTask,
  onAdd,
}: {
  anchor: string
  today: string
  events: EventItem[]
  tasks: Task[]
  onPick: (d: string) => void
  onEvent: (ev: EventItem, day: string) => void
  onTask: (t: Task) => void
  onAdd: (d: string) => void
}) {
  const a = parseYmd(anchor)
  const month = a.getMonth()
  const first = new Date(a.getFullYear(), month, 1)
  const lastDate = new Date(a.getFullYear(), month + 1, 0).getDate()
  const lead = (first.getDay() + 6) % 7
  const weeks = Math.ceil((lead + lastDate) / 7)
  const start = startOfWeek(first)
  const ym = `${a.getFullYear()}-${month}`

  const cells = useMemo(() => Array.from({ length: weeks * 7 }, (_, i) => ymd(addDays(start, i))), [ym, weeks]) // eslint-disable-line
  const byDay = useMemo(() => new Map(cells.map((d) => [d, eventsOn(events, d)])), [cells, events])
  const tasksByDay = useMemo(() => {
    const m = new Map<string, Task[]>()
    for (const t of tasks) if (t.due) m.set(t.due, [...(m.get(t.due) ?? []), t])
    return m
  }, [tasks])

  const selEvents = eventsOn(events, anchor)
  const selTasks = tasksByDay.get(anchor) ?? []

  return (
    <>
      <div className="mgrid">
        {['一', '二', '三', '四', '五', '六', '日'].map((w) => (
          <div key={w} className="mhead">
            {w}
          </div>
        ))}
        {cells.map((d) => {
          const dt = parseYmd(d)
          const evs = byDay.get(d) ?? []
          const ts = tasksByDay.get(d) ?? []
          const cls = 'mcell' + (dt.getMonth() !== month ? ' other' : '') + (d === today ? ' today' : '') + (d === anchor ? ' sel' : '')
          return (
            <button key={d} className={cls} onClick={() => onPick(d)} aria-label={`${md(dt)}，${evs.length} 个日程，${ts.length} 个待办`}>
              <span className="dn">{dt.getDate()}</span>
              <span className="mdots" aria-hidden="true">
                {evs.slice(0, 3).map((e) => (
                  <i key={e.id} />
                ))}
                {ts.length > 0 && <i className="t" />}
              </span>
              <span className="mtitles" aria-hidden="true">
                {evs.slice(0, 3).map((e) => (
                  <span key={e.id}>
                    {e.start} {e.title}
                  </span>
                ))}
                {evs.length > 3 && <em>还有 {evs.length - 3} 项</em>}
                {ts.slice(0, 1).map((t) => (
                  <span key={t.id}>○ {t.title}</span>
                ))}
              </span>
            </button>
          )
        })}
      </div>

      <section className="sec">
        <div className="sec-head">
          <h2 className="label">
            {md(a)} {weekdayName(a)}
          </h2>
          <button className="text-btn" onClick={() => onAdd(anchor)}>
            在这天新建日程
          </button>
        </div>
        {selEvents.length === 0 && selTasks.length === 0 && <div className="empty">这天没有安排</div>}
        {selEvents.map((ev) => (
          <button key={ev.id} className="ev-row" onClick={() => onEvent(ev, anchor)}>
            <span className="ev-dot" />
            <span className="ev-time">{ev.start}</span>
            <span className="ev-text">
              <span className="ev-title">{ev.title}</span>
              <span className="ev-meta">{[ev.place, `至 ${ev.end}`].filter(Boolean).join(' · ')}</span>
            </span>
          </button>
        ))}
        {selTasks.map((t) => (
          <TaskRow key={t.id} task={t} today={today} onOpen={() => onTask(t)} />
        ))}
      </section>
    </>
  )
}

import { useMemo, useState } from 'react'
import { IPlus } from '../components/Icons'
import { MeButton } from '../components/MeLink'
import { SleepBlock, TaskRow, sortTasks } from '../components/rows'
import { useSheet } from '../components/sheets'
import { TasksDB, useEvents, useFocuses, useNotes, useSleeps, useTasks, type MutterSource } from '../db'
import { MutterSheet } from '../components/mutter'
import { durText, md, toMin, useNow, weekdayName, ymd } from '../lib/date'
import { eventsOn } from '../lib/recur'
import { isEnter } from '../lib/keys'
import { displayName, isBirthday, useProfile } from '../lib/profile'
import { useSession } from '../lib/supabase'

export default function Today() {
  const now = useNow(30000)
  const nowD = new Date(now)
  const today = ymd(nowD)
  const nowMin = nowD.getHours() * 60 + nowD.getMinutes()

  const events = useEvents()
  const tasks = useTasks()
  const sleeps = useSleeps()
  const notes = useNotes()
  const focuses = useFocuses()
  const [mutter, setMutter] = useState<MutterSource | null>(null)
  const { open, node } = useSheet()
  const { profile } = useProfile()
  const { session } = useSession()
  const bday = isBirthday(profile?.birthday ?? null, nowD)
  const who = displayName(profile, session?.user.email)
  const [draft, setDraft] = useState('')

  const loading = !events || !tasks || !sleeps || !notes

  const rows = useMemo(() => {
    if (!events) return []
    let nextFound = false
    return eventsOn(events, today).map((ev) => {
      const s = toMin(ev.start)
      const e = toMin(ev.end)
      let kind: 'past' | 'now' | 'next' | 'later'
      if (e <= nowMin) kind = 'past'
      else if (s <= nowMin) kind = 'now'
      else if (!nextFound) {
        kind = 'next'
        nextFound = true
      } else kind = 'later'
      const status =
        kind === 'past' ? '已结束' : kind === 'now' ? '进行中' : kind === 'next' ? `${durText((s - nowMin) * 60000)}后` : ''
      const meta = [ev.place, `至 ${ev.end}`, status].filter(Boolean).join(' · ')
      return { ev, kind, meta }
    })
  }, [events, today, nowMin])

  // 今天页只放未完成的，和今天刚勾掉的
  const todo = useMemo(
    () => (tasks ?? []).filter((t) => !t.done || (t.doneAt != null && ymd(new Date(t.doneAt)) === today)).sort(sortTasks),
    [tasks, today],
  )
  const shown = todo.slice(0, 7)
  const left = todo.filter((t) => !t.done).length

  const addTask = async () => {
    const title = draft.trim()
    if (!title) return
    await TasksDB.add({ title, due: null, done: false, doneAt: null, remindAt: null })
    setDraft('')
  }

  return (
    <div className="page">
      <header className="page-head">
        <div className="today-title">
          <MeButton />
          <div>
            <div className="eyebrow">{weekdayName(nowD)}</div>
            <h1 className="h1">{md(nowD)}</h1>
            {bday && <p className="bday">生日快乐{who ? `，${who}` : ''}</p>}
          </div>
        </div>
        <button className="fab" aria-label="新建" onClick={() => open({ kind: 'add', date: today })}>
          <IPlus size={20} sw={2} />
        </button>
      </header>

      <div className="today-cols">
        <section className="sec">
          <div className="sec-head">
            <h2 className="label">日程</h2>
            <a className="sec-meta" href="#/record/schedule">
              {rows.length ? `${rows.length} 项 · 看日历` : '看日历'}
            </a>
          </div>
          {!loading && rows.length === 0 && (
            <div className="empty">
              今天没有日程。{' '}
              <button className="text-btn" onClick={() => open({ kind: 'event', props: { defaults: { date: today } } })}>
                添加一个
              </button>
            </div>
          )}
          {rows.map((r) => (
            <button
              key={r.ev.id}
              className={'ev-row ' + r.kind}
              onClick={() => open({ kind: 'event', props: { event: r.ev, occurrence: today } })}
            >
              <span className="ev-dot" />
              <span className="ev-time">{r.ev.start}</span>
              <span className="ev-text">
                <span className="ev-title">{r.ev.title}</span>
                <span className="ev-meta">{r.meta}</span>
              </span>
            </button>
          ))}
        </section>

        <div className="today-side">
          <section className="sec">
            <div className="sec-head">
              <h2 className="label">待办</h2>
              <span className="sec-meta">{left ? `${left} 项未完成` : todo.length ? '全部完成' : ''}</span>
            </div>
            {shown.map((t) => (
              <TaskRow key={t.id} task={t} today={today} onOpen={() => open({ kind: 'task', task: t })} />
            ))}
            <div className="add-row">
              <IPlus size={18} />
              <input
                type="text"
                placeholder="添加待办，回车保存"
                aria-label="添加待办"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => isEnter(e) && addTask()}
              />
            </div>
            {todo.length > shown.length && (
              <a className="text-btn" href="#/record/tasks">
                查看全部 {todo.length} 项
              </a>
            )}
          </section>

          <SleepBlock
            sleeps={sleeps ?? []}
            now={now}
            onEdit={(s) => open({ kind: 'sleep', sleep: s })}
            onBackfill={(d) => open({ kind: 'sleep', defaults: d })}
            focuses={focuses ?? []}
            onMutter={setMutter}
          />
        </div>
      </div>
      {node}
      {mutter && <MutterSheet source={mutter} onClose={() => setMutter(null)} />}
    </div>
  )
}

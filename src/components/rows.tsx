import { FocusesDB, SleepsDB, TasksDB, type Focus, type MutterSource, type Sleep, type Task } from '../db'
import { dayDiff, durShort, durText, hm, md, relDue, ymd } from '../lib/date'
import { isNap } from '../lib/sleep'
import { IChat, ICheck, ICup, IFocus, IMoon, ISun } from './Icons'

/** 结束专注；不到一分钟当成误触，直接撤销 */
function endFocus(f: Focus) {
  if (Date.now() - f.start < 60000) return FocusesDB.remove(f.id)
  return FocusesDB.update(f.id, { end: Date.now() })
}

export function TaskRow({ task, today, onOpen }: { task: Task; today: string; onOpen: () => void }) {
  const d = task.due ? dayDiff(task.due, today) : null
  const hot = !task.done && d !== null && d <= 1
  return (
    <div className={'task-row' + (task.done ? ' done' : '')}>
      <button
        className="check"
        aria-pressed={task.done}
        aria-label={(task.done ? '标记为未完成：' : '标记为完成：') + task.title}
        onClick={() => TasksDB.update(task.id, { done: !task.done, doneAt: task.done ? null : Date.now() })}
      >
        <span className="box">{task.done && <ICheck size={12} sw={3.5} />}</span>
      </button>
      <button className="task-title" onClick={onOpen}>
        {task.title}
      </button>
      {task.due && <span className={'due' + (hot ? ' hot' : '')}>{relDue(task.due, today)}</span>}
    </div>
  )
}

/** 未完成排前面；按截止日期，没有截止日期的放最后 */
export function sortTasks(a: Task, b: Task) {
  if (a.done !== b.done) return a.done ? 1 : -1
  if (a.done && b.done) return (b.doneAt ?? 0) - (a.doneAt ?? 0)
  if (a.due !== b.due) {
    if (!a.due) return 1
    if (!b.due) return -1
    return a.due.localeCompare(b.due)
  }
  return a.createdAt - b.createdAt
}

/** 今天专注了多久（跨零点的那段只算今天的部分；还在专注的算到现在） */
export function focusToday(focuses: Focus[], now: number) {
  const d0 = new Date(now)
  d0.setHours(0, 0, 0, 0)
  const from = d0.getTime()
  return focuses.reduce((sum, f) => {
    const a = Math.max(f.start, from)
    const b = Math.min(f.end ?? now, now)
    return b > a ? sum + b - a : sum
  }, 0)
}

/**
 * 首页最下面的大按钮。
 * - 平时：[专注] [睡觉]
 * - 睡觉中：[失眠碎碎念] [起床]
 * - 专注中：[休息] [分心碎碎念]
 * 作息页只用睡觉 / 起床（不传 focuses）。
 */
export function SleepBlock({
  sleeps,
  now,
  onEdit,
  onBackfill,
  focuses,
  onMutter,
}: {
  sleeps: Sleep[]
  now: number
  onEdit: (s: Sleep) => void
  onBackfill: (d: { start: number; end: number }) => void
  focuses?: Focus[]
  onMutter?: (src: MutterSource) => void
}) {
  const open = sleeps.filter((s) => s.end == null).sort((a, b) => b.start - a.start)[0]
  const done = sleeps.filter((s) => s.end != null).sort((a, b) => b.end! - a.end!)
  const lastEnd = done[0]
  const lastNight = done.find((s) => !isNap(s))
  const today = ymd(new Date(now))

  let sub: string
  if (open) {
    sub = `${hm(open.start)} 入睡` + (isNap(open) ? ' · 起床后记为午睡' : '')
  } else if (lastNight) {
    const endDay = ymd(new Date(lastNight.end!))
    const when = endDay === today ? '昨夜' : md(new Date(lastNight.end!))
    sub = `${when} ${hm(lastNight.start)} – ${hm(lastNight.end!)} · ${durText(lastNight.end! - lastNight.start)}`
  } else {
    sub = '还没有睡眠记录'
  }

  const hour = new Date(now).getHours()
  // 早上醒来却没有昨晚的记录：多半是忘了按“睡觉”
  const forgotSleep = !open && hour >= 4 && hour < 14 && !(lastEnd && now - lastEnd.end! < 12 * 3600000)
  // 睡了超过 16 小时：多半是忘了按“起床”
  const forgotWake = open && now - open.start > 16 * 3600000

  const focus = focuses?.filter((f) => f.end == null).sort((a, b) => b.start - a.start)[0]
  const withFocus = !!focuses

  const press = async () => {
    if (!open) {
      // 睡觉时顺手结束还在进行的专注
      if (focus) await endFocus(focus)
      SleepsDB.add({ start: Date.now(), end: null })
    }
    // 不到一分钟就按“起床”，当成误触，直接撤销
    else if (now - open.start < 60000) SleepsDB.remove(open.id)
    else SleepsDB.update(open.id, { end: Date.now() })
  }
  const pressFocus = () => {
    if (!focus) FocusesDB.add({ start: Date.now(), end: null })
    else endFocus(focus)
  }
  const focusMs = focuses ? focusToday(focuses, now) : 0

  const sleepBtn = (
    <button className={'pill' + (open ? ' asleep' : '')} onClick={press}>
      <span className="pill-main">
        {open ? <ISun size={20} /> : <IMoon size={20} />}
        {open ? '起床' : '睡觉'}
      </span>
      <span className="pill-meta">
        {open
          ? now - open.start < 60000
            ? withFocus
              ? '误触？再按撤销'
              : '误触？现在按会撤销'
            : `已睡 ${durShort(now - open.start)}`
          : lastEnd
            ? `已清醒 ${durShort(now - lastEnd.end!)}`
            : ''}
      </span>
    </button>
  )

  let buttons
  if (!withFocus) buttons = sleepBtn
  else if (open)
    buttons = (
      <div className="pill-row">
        <button className="pill ghost" onClick={() => onMutter?.('insomnia')}>
          <span className="pill-main">
            <IChat size={20} />
            失眠碎碎念
          </span>
        </button>
        {sleepBtn}
      </div>
    )
  else if (focus)
    buttons = (
      <div className="pill-row">
        <button className="pill asleep" onClick={pressFocus}>
          <span className="pill-main">
            <ICup size={20} />
            休息
          </span>
          <span className="pill-meta">
            {now - focus.start < 60000 ? '误触？再按撤销' : `已专注 ${durShort(now - focus.start)}`}
          </span>
        </button>
        <button className="pill ghost" onClick={() => onMutter?.('distract')}>
          <span className="pill-main">
            <IChat size={20} />
            分心碎碎念
          </span>
        </button>
      </div>
    )
  else
    buttons = (
      <div className="pill-row">
        <button className="pill" onClick={pressFocus}>
          <span className="pill-main">
            <IFocus size={20} />
            专注
          </span>
        </button>
        {sleepBtn}
      </div>
    )

  return (
    <section className="sleep-sec">
      <div className="sec-head">
        {withFocus ? (
          <span className="sec-meta">{focusMs >= 60000 ? `今天专注 ${durText(focusMs)}` : ''}</span>
        ) : (
          <h2 className="label">作息</h2>
        )}
        <span className="sec-meta">{sub}</span>
      </div>
      {buttons}
      {forgotSleep && (
        <button
          className="text-btn"
          onClick={() => {
            const d = new Date(now)
            d.setDate(d.getDate() - 1)
            d.setHours(23, 30, 0, 0)
            onBackfill({ start: d.getTime(), end: now })
          }}
        >
          昨晚忘了按“睡觉”？补录一下
        </button>
      )}
      {forgotWake && (
        <button className="text-btn" onClick={() => onEdit(open)}>
          是不是忘了按“起床”？改一下起床时间
        </button>
      )}
    </section>
  )
}

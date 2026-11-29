import { useMemo, useState } from 'react'
import { IPlus } from '../components/Icons'
import { TaskRow, sortTasks } from '../components/rows'
import { useSheet } from '../components/sheets'
import { TasksDB, useTasks, type Task } from '../db'
import { dayDiff, useNow, ymd } from '../lib/date'
import { isEnter } from '../lib/keys'

const GROUPS = ['已过期', '今天', '明天', '以后', '没有截止日期'] as const

function groupOf(t: Task, today: string): (typeof GROUPS)[number] {
  if (!t.due) return '没有截止日期'
  const d = dayDiff(t.due, today)
  if (d < 0) return '已过期'
  if (d === 0) return '今天'
  if (d === 1) return '明天'
  return '以后'
}

export default function TasksView() {
  const now = useNow(60000)
  const today = ymd(new Date(now))
  const tasks = useTasks()
  const { open, node } = useSheet()
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const [showDone, setShowDone] = useState(false)

  const sorted = useMemo(() => (tasks ?? []).slice().sort(sortTasks), [tasks])
  const undone = sorted.filter((t) => !t.done)
  const done = sorted.filter((t) => t.done)

  const add = async () => {
    const t = title.trim()
    if (!t) return
    await TasksDB.add({ title: t, due: due || null, done: false, doneAt: null, remindAt: null })
    setTitle('')
    setDue('')
  }

  return (
    <>
      <div className="add-row">
        <IPlus size={18} />
        <input
          type="text"
          placeholder="添加待办，回车保存"
          aria-label="添加待办"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => isEnter(e) && add()}
        />
        <input type="date" aria-label="截止日期（可以不填）" value={due} onChange={(e) => setDue(e.target.value)} />
      </div>

      {tasks && undone.length === 0 && <div className="empty">没有未完成的待办。</div>}

      {GROUPS.map((g) => {
        const items = undone.filter((t) => groupOf(t, today) === g)
        if (!items.length) return null
        return (
          <section key={g} className="sec">
            <div className="sec-head">
              <h2 className="label">{g}</h2>
              <span className="sec-meta">{items.length}</span>
            </div>
            {items.map((t) => (
              <TaskRow key={t.id} task={t} today={today} onOpen={() => open({ kind: 'task', task: t })} />
            ))}
          </section>
        )
      })}

      {done.length > 0 && (
        <section className="sec">
          <button className="text-btn" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>
            {showDone ? '收起已完成' : `显示已完成（${done.length}）`}
          </button>
          {showDone &&
            done.slice(0, 100).map((t) => <TaskRow key={t.id} task={t} today={today} onOpen={() => open({ kind: 'task', task: t })} />)}
        </section>
      )}
      {node}
    </>
  )
}

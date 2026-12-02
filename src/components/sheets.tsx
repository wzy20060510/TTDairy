import { useCallback, useState, type ReactNode } from 'react'
import { EventsDB, NotesDB, SleepsDB, TasksDB, type EventItem, type Repeat, type Sleep, type Task } from '../db'
import { durText, fromLocalInput, fromMin, md, nextHalfHour, parseYmd, toLocalInput, toMin, ymd } from '../lib/date'
import { go } from '../lib/nav'
import { isEnter } from '../lib/keys'
import { isNative } from '../lib/native'
import { isNap } from '../lib/sleep'
import { ICalendar, ICheck, IMoon, IPen } from './Icons'
import { ConfirmButton, Field, Seg, Sheet } from './ui'

/* ---------------- 日程 ---------------- */

export interface EventSheetProps {
  event?: EventItem
  occurrence?: string // 从哪一天点进来的（删除“这一次”用）
  defaults?: { date?: string; start?: string; end?: string }
  onClose: () => void
}

const REPEATS: { value: Repeat; label: string }[] = [
  { value: 'none', label: '不重复' },
  { value: 'daily', label: '每天' },
  { value: 'weekly', label: '每周' },
  { value: 'monthly', label: '每月' },
]

export function EventSheet({ event, occurrence, defaults, onClose }: EventSheetProps) {
  const [f, setF] = useState(() => {
    if (event) return { ...event }
    const s = defaults?.start ? toMin(defaults.start) : nextHalfHour()
    return {
      title: '',
      place: '',
      note: '',
      date: defaults?.date ?? ymd(new Date()),
      start: defaults?.start ?? fromMin(s),
      end: defaults?.end ?? fromMin(Math.min(s + 60, 23 * 60 + 59)),
      repeat: 'none' as Repeat,
      until: null as string | null,
      exdates: [] as string[],
      remind: null as number | null,
    }
  })
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }))
  const timeOk = toMin(f.end) > toMin(f.start)
  const valid = f.title.trim() !== '' && timeOk && !!f.date

  const save = async () => {
    const data = {
      title: f.title.trim(),
      place: f.place.trim(),
      note: f.note,
      date: f.date,
      start: f.start,
      end: f.end,
      repeat: f.repeat,
      until: f.repeat === 'none' ? null : f.until || null,
      exdates: f.exdates,
      remind: f.remind,
    }
    if (event) await EventsDB.update(event.id, data)
    else await EventsDB.add(data)
    onClose()
  }

  const recurring = !!event && event.repeat !== 'none'

  return (
    <Sheet title={event ? '编辑日程' : '新建日程'} onClose={onClose} onSave={save} saveDisabled={!valid}>
      <input
        className="title-input"
        placeholder="日程标题"
        aria-label="日程标题"
        value={f.title}
        autoFocus={!event}
        onChange={(e) => set({ title: e.target.value })}
        onKeyDown={(e) => isEnter(e) && valid && save()}
      />
      <Field label={f.repeat === 'none' ? '日期' : '从哪天开始'}>
        <input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} />
      </Field>
      <div className="row2">
        <Field label="开始">
          <input type="time" value={f.start} onChange={(e) => set({ start: e.target.value })} />
        </Field>
        <Field label="结束">
          <input type="time" value={f.end} onChange={(e) => set({ end: e.target.value })} />
        </Field>
      </div>
      {!timeOk && <p className="hint warn">结束时间要晚于开始时间</p>}
      <Field label="地点">
        <input placeholder="可以不填" value={f.place} onChange={(e) => set({ place: e.target.value })} />
      </Field>
      <div className="field">
        <span className="flabel">重复</span>
        <Seg options={REPEATS} value={f.repeat} onChange={(v) => set({ repeat: v })} full label="重复" />
      </div>
      {f.repeat !== 'none' && (
        <Field label="重复到" hint="不填就一直重复下去">
          <input type="date" value={f.until ?? ''} min={f.date} onChange={(e) => set({ until: e.target.value || null })} />
        </Field>
      )}
      <Field label="提醒" hint={isNative ? '到时间会发通知提醒你。' : '提醒时间会先存着，网页版不会弹出通知，在安卓 / 鸿蒙安装包里才生效。'}>
        <select value={f.remind ?? ''} onChange={(e) => set({ remind: e.target.value === '' ? null : Number(e.target.value) })}>
          <option value="">不提醒</option>
          <option value="0">开始时</option>
          <option value="5">提前 5 分钟</option>
          <option value="15">提前 15 分钟</option>
          <option value="30">提前 30 分钟</option>
          <option value="60">提前 1 小时</option>
        </select>
      </Field>
      <Field label="备注">
        <textarea value={f.note} onChange={(e) => set({ note: e.target.value })} />
      </Field>
      {event && (
        <div className="del-area">
          {recurring && occurrence ? (
            <>
              <button
                type="button"
                className="btn ghost"
                onClick={async () => {
                  await EventsDB.update(event.id, { exdates: [...event.exdates, occurrence] })
                  onClose()
                }}
              >
                只删除这一次（{md(parseYmd(occurrence))}）
              </button>
              <ConfirmButton
                label="删除整个重复系列"
                confirmLabel="再点一次确认删除"
                onConfirm={async () => {
                  await EventsDB.remove(event.id)
                  onClose()
                }}
              />
            </>
          ) : (
            <ConfirmButton
              label="删除日程"
              confirmLabel="再点一次确认删除"
              onConfirm={async () => {
                await EventsDB.remove(event.id)
                onClose()
              }}
            />
          )}
        </div>
      )}
    </Sheet>
  )
}

/* ---------------- 待办 ---------------- */

export function TaskSheet({ task, onClose }: { task?: Task; onClose: () => void }) {
  const [title, setTitle] = useState(task?.title ?? '')
  const [due, setDue] = useState(task?.due ?? '')
  const [remindAt, setRemindAt] = useState(task?.remindAt ?? '')
  const valid = title.trim() !== ''

  const save = async () => {
    const data = { title: title.trim(), due: due || null, remindAt: remindAt || null }
    if (task) await TasksDB.update(task.id, data)
    else await TasksDB.add({ ...data, done: false, doneAt: null })
    onClose()
  }

  return (
    <Sheet title={task ? '编辑待办' : '新建待办'} onClose={onClose} onSave={save} saveDisabled={!valid}>
      <input
        className="title-input"
        placeholder="要做什么"
        aria-label="待办内容"
        value={title}
        autoFocus={!task}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => isEnter(e) && valid && save()}
      />
      <Field label="截止日期" hint="有截止日期的待办会显示在日程的日历上">
        <div className="inline">
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          {due && (
            <button type="button" className="btn ghost sm" onClick={() => setDue('')}>
              清除
            </button>
          )}
        </div>
      </Field>
      <Field label="提醒" hint={isNative ? '到时间会发通知提醒你。' : '网页版不会弹出通知，在安卓 / 鸿蒙安装包里才生效。'}>
        <div className="inline">
          <input type="datetime-local" value={remindAt} onChange={(e) => setRemindAt(e.target.value)} />
          {remindAt && (
            <button type="button" className="btn ghost sm" onClick={() => setRemindAt('')}>
              清除
            </button>
          )}
        </div>
      </Field>
      {task && (
        <div className="del-area">
          <button
            type="button"
            className="btn ghost"
            onClick={async () => {
              await TasksDB.update(task.id, { done: !task.done, doneAt: task.done ? null : Date.now() })
              onClose()
            }}
          >
            {task.done ? '标记为未完成' : '标记为完成'}
          </button>
          <ConfirmButton
            label="删除待办"
            confirmLabel="再点一次确认删除"
            onConfirm={async () => {
              await TasksDB.remove(task.id)
              onClose()
            }}
          />
        </div>
      )}
    </Sheet>
  )
}

/* ---------------- 作息 ---------------- */

export function SleepSheet({
  sleep,
  defaults,
  onClose,
}: {
  sleep?: Sleep
  defaults?: { start: number; end: number | null }
  onClose: () => void
}) {
  const init = sleep ?? defaults ?? { start: Date.now() - 8 * 3600000, end: Date.now() }
  const [start, setStart] = useState(toLocalInput(init.start))
  const [end, setEnd] = useState(init.end != null ? toLocalInput(init.end) : '')

  const s = start ? fromLocalInput(start) : NaN
  const e = end ? fromLocalInput(end) : null
  const ongoing = e == null
  let problem = ''
  if (Number.isNaN(s)) problem = '请填写入睡时间'
  else if (!ongoing && e! <= s) problem = '起床时间要晚于入睡时间'
  else if (!ongoing && e! - s > 20 * 3600000) problem = '一段睡眠不能超过 20 小时，检查一下日期'
  else if (s > Date.now() + 60000) problem = '入睡时间不能在未来'
  else if (ongoing && sleep == null) problem = '补录时请把起床时间也填上'

  const save = async () => {
    if (problem) return
    if (sleep) await SleepsDB.update(sleep.id, { start: s, end: e })
    else await SleepsDB.add({ start: s, end: e })
    onClose()
  }

  return (
    <Sheet title={sleep ? '修改睡眠' : '补录睡眠'} onClose={onClose} onSave={save} saveDisabled={!!problem}>
      <Field label="入睡">
        <input type="datetime-local" value={start} onChange={(ev) => setStart(ev.target.value)} />
      </Field>
      <Field label="起床" hint={sleep && ongoing ? '留空表示还在睡' : undefined}>
        <input type="datetime-local" value={end} onChange={(ev) => setEnd(ev.target.value)} />
      </Field>
      {problem ? (
        <p className="hint warn">{problem}</p>
      ) : (
        <div className="summary-line">
          {ongoing ? '正在睡眠' : `共 ${durText(e! - s)}`} · {isNap({ start: s }) ? '午睡' : '夜间睡眠'}
        </div>
      )}
      <p className="hint">10:00 到 19:00 之间开始的睡眠会算作午睡。</p>
      {sleep && (
        <div className="del-area">
          <ConfirmButton
            label="删除这条记录"
            confirmLabel="再点一次确认删除"
            onConfirm={async () => {
              await SleepsDB.remove(sleep.id)
              onClose()
            }}
          />
        </div>
      )}
    </Sheet>
  )
}

/* ---------------- 感想 ---------------- */

export async function newNote() {
  const id = await NotesDB.add({ title: '', body: '', tags: [], images: [], date: Date.now() })
  go('#/notes/' + id)
}

/* ---------------- 统一管理当前打开的弹层 ---------------- */

export type SheetState =
  | { kind: 'event'; props: Omit<EventSheetProps, 'onClose'> }
  | { kind: 'task'; task?: Task }
  | { kind: 'sleep'; sleep?: Sleep; defaults?: { start: number; end: number | null } }
  | { kind: 'add'; date?: string; only?: AddKind[] }
  | null

export function useSheet() {
  const [s, setS] = useState<SheetState>(null)
  const close = useCallback(() => setS(null), [])
  let node: ReactNode = null
  if (s?.kind === 'event') node = <EventSheet {...s.props} onClose={close} />
  else if (s?.kind === 'task') node = <TaskSheet task={s.task} onClose={close} />
  else if (s?.kind === 'sleep') node = <SleepSheet sleep={s.sleep} defaults={s.defaults} onClose={close} />
  else if (s?.kind === 'add') {
    const date = s.date
    node = (
      <AddMenu
        only={s.only}
        onClose={close}
        onPick={(k) => {
          if (k === 'event') setS({ kind: 'event', props: { defaults: { date } } })
          else if (k === 'task') setS({ kind: 'task' })
          else if (k === 'sleep') setS({ kind: 'sleep' })
          else {
            setS(null)
            newNote()
          }
        }}
      />
    )
  }
  return { open: setS, node }
}

/* ---------------- “+” 菜单 ---------------- */

export type AddKind = 'event' | 'task' | 'sleep' | 'note'

export function AddMenu({ onPick, onClose, only }: { onPick: (k: AddKind) => void; onClose: () => void; only?: AddKind[] }) {
  // 记录页（only 有值）里叫“任务”，和那边的标签一致
  const all: { k: AddKind; label: string; sub: string; icon: ReactNode }[] = [
    { k: 'event', label: '日程', sub: '有具体时间段的安排', icon: <ICalendar size={20} /> },
    { k: 'task', label: only ? '任务' : '待办', sub: '要完成的事，可以设截止日期', icon: <ICheck size={20} /> },
    { k: 'sleep', label: '补录睡眠', sub: '忘了按睡觉 / 起床时用', icon: <IMoon size={20} /> },
    { k: 'note', label: '感想', sub: '写一篇日记', icon: <IPen size={20} /> },
  ]
  const items = only ? all.filter((it) => only.includes(it.k)) : all
  return (
    <Sheet title="新建" onClose={onClose}>
      <div className="menu-list">
        {items.map((it) => (
          <button key={it.k} className="menu-item" onClick={() => onPick(it.k)}>
            <span className="mi-icon">{it.icon}</span>
            <span>
              {it.label}
              <small>{it.sub}</small>
            </span>
          </button>
        ))}
      </div>
    </Sheet>
  )
}

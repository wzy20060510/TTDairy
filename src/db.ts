import Dexie, { type Table } from 'dexie'
import { useLiveQuery } from 'dexie-react-hooks'

/**
 * 每条记录都带 id / 时间戳 / 软删除标记。
 * dirty = 1 表示本地改过、还没上传到云端。
 */
export interface Base {
  id: string
  createdAt: number
  updatedAt: number
  deleted: 0 | 1
  dirty?: 0 | 1
}

export type Repeat = 'none' | 'daily' | 'weekly' | 'monthly'

export interface EventItem extends Base {
  title: string
  place: string
  note: string
  date: string // 第一次发生的日期 YYYY-MM-DD
  start: string // HH:mm
  end: string // HH:mm
  repeat: Repeat
  until: string | null // 重复到哪天（含）
  exdates: string[] // 被单独删掉的那几次
  remind: number | null // 提前几分钟提醒；网页版只存不提醒
}

export interface Task extends Base {
  title: string
  due: string | null
  done: boolean
  doneAt: number | null
  remindAt: string | null // datetime-local 格式
}

export interface Sleep extends Base {
  start: number
  end: number | null // null = 还在睡
}

export interface Note extends Base {
  title: string
  body: string
  tags: string[]
  images: string[] // images 表里的 id
  date: number
}

export interface ImageRec {
  id: string
  blob: Blob
  createdAt: number
  uploaded?: 0 | 1
}

export type TableName = 'events' | 'tasks' | 'sleeps' | 'notes'
export const TABLES: TableName[] = ['events', 'tasks', 'sleeps', 'notes']

class TTDB extends Dexie {
  events!: Table<EventItem, string>
  tasks!: Table<Task, string>
  sleeps!: Table<Sleep, string>
  notes!: Table<Note, string>
  images!: Table<ImageRec, string>

  constructor() {
    super('ttdairy')
    this.version(1).stores({
      events: 'id, date, updatedAt',
      tasks: 'id, due, updatedAt',
      sleeps: 'id, start, updatedAt',
      notes: 'id, date, *tags, updatedAt',
      images: 'id',
    })
    // v2：加上同步用的 dirty / uploaded 标记，已有数据全部标成待上传
    this.version(2)
      .stores({
        events: 'id, date, updatedAt, dirty',
        tasks: 'id, due, updatedAt, dirty',
        sleeps: 'id, start, updatedAt, dirty',
        notes: 'id, date, *tags, updatedAt, dirty',
        images: 'id, uploaded',
      })
      .upgrade(async (tx) => {
        for (const t of TABLES) await tx.table(t).toCollection().modify({ dirty: 1 })
        await tx.table('images').toCollection().modify({ uploaded: 0 })
      })
  }
}

export const db = new TTDB()

/** 本地数据有改动时发出通知，同步模块据此安排上传 */
export const localChange = new EventTarget()
export const notifyChange = () => localChange.dispatchEvent(new Event('change'))
/** 从云端拉下来的数据写进本地时发出（不触发上传） */
export const remoteChange = new EventTarget()

export function uid(): string {
  // randomUUID 只在 https / localhost 下可用，局域网 http 访问时走后备
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 3) | 8).toString(16)
  })
}

type Fields<T> = Omit<T, keyof Base>

function crud<T extends Base>(table: Table<T, string>) {
  return {
    async add(f: Fields<T>) {
      const now = Date.now()
      const rec = { ...f, id: uid(), createdAt: now, updatedAt: now, deleted: 0, dirty: 1 } as T
      await table.add(rec)
      notifyChange()
      return rec.id
    },
    async update(id: string, patch: Partial<Fields<T>>) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const n = await table.update(id, { ...patch, updatedAt: Date.now(), dirty: 1 } as any)
      notifyChange()
      return n
    },
    async remove(id: string) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const n = await table.update(id, { deleted: 1, updatedAt: Date.now(), dirty: 1 } as any)
      notifyChange()
      return n
    },
  }
}

export const EventsDB = crud(db.events)
export const TasksDB = crud(db.tasks)
export const SleepsDB = crud(db.sleeps)
export const NotesDB = crud(db.notes)

const alive = <T extends Base>(xs: T[] | undefined) => (xs ? xs.filter((x) => !x.deleted) : undefined)

/** 返回 undefined 表示还在读取 */
export const useEvents = () => alive(useLiveQuery(() => db.events.toArray(), []))
export const useTasks = () => alive(useLiveQuery(() => db.tasks.toArray(), []))
export const useSleeps = () => alive(useLiveQuery(() => db.sleeps.toArray(), []))
export const useNotes = () => alive(useLiveQuery(() => db.notes.toArray(), []))

/** 本地还有多少条（不含已删除） */
export async function countLocal() {
  let n = 0
  for (const t of TABLES) n += await db.table(t).filter((x: Base) => !x.deleted).count()
  return n
}

/** 还没上传的改动数量 */
export async function countPending() {
  let n = 0
  for (const t of TABLES) n += await db.table(t).where('dirty').equals(1).count()
  return n + (await db.images.where('uploaded').equals(0).count())
}

/* ---------- 备份 ---------- */

const blobToDataUrl = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result as string)
    r.onerror = rej
    r.readAsDataURL(b)
  })

export async function exportAll() {
  const images = await db.images.toArray()
  return {
    app: 'TTDairy',
    version: 1,
    exportedAt: new Date().toISOString(),
    events: await db.events.toArray(),
    tasks: await db.tasks.toArray(),
    sleeps: await db.sleeps.toArray(),
    notes: await db.notes.toArray(),
    images: await Promise.all(images.map(async (i) => ({ id: i.id, createdAt: i.createdAt, data: await blobToDataUrl(i.blob) }))),
  }
}

export async function importAll(data: Awaited<ReturnType<typeof exportAll>>) {
  if (data?.app !== 'TTDairy') throw new Error('不是 TTDairy 的备份文件')
  const images = await Promise.all(
    (data.images ?? []).map(async (i) => ({
      id: i.id,
      createdAt: i.createdAt,
      blob: await (await fetch(i.data)).blob(),
      uploaded: 0 as const,
    })),
  )
  const mark = <T extends Base>(xs: T[] | undefined) => (xs ?? []).map((x) => ({ ...x, dirty: 1 as const }))
  await db.transaction('rw', [db.events, db.tasks, db.sleeps, db.notes, db.images], async () => {
    await db.events.bulkPut(mark(data.events))
    await db.tasks.bulkPut(mark(data.tasks))
    await db.sleeps.bulkPut(mark(data.sleeps))
    await db.notes.bulkPut(mark(data.notes))
    await db.images.bulkPut(images)
  })
  notifyChange()
}

export async function clearAll() {
  await Promise.all([db.events.clear(), db.tasks.clear(), db.sleeps.clear(), db.notes.clear(), db.images.clear()])
}

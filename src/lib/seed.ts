import { db, notifyChange, uid, type EventItem, type Note, type Sleep, type Task } from '../db'
import { addDays, startOfDay, startOfWeek, ymd } from './date'

/** 固定种子的伪随机数，示例数据每次都一样 */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const H = 3600000
const M = 60000

export async function seedDemo() {
  const now = Date.now()
  const base = { createdAt: now, updatedAt: now, deleted: 0 as const, dirty: 1 as const }
  const today = startOfDay(new Date())
  const d = (n: number) => ymd(addDays(today, n))

  // 课程：从三周前的周一开始每周重复，持续到十周后
  const firstMon = addDays(startOfWeek(today), -21)
  const c = (wd: number) => ymd(addDays(firstMon, wd))
  const termEnd = ymd(addDays(startOfWeek(today), 70))

  const ev = (f: Partial<EventItem> & Pick<EventItem, 'title' | 'date' | 'start' | 'end'>): EventItem => ({
    id: uid(),
    ...base,
    place: '',
    note: '',
    repeat: 'none',
    until: null,
    exdates: [],
    remind: null,
    ...f,
  })

  const events: EventItem[] = [
    ev({ title: '自动控制原理', place: '教学楼 A302', date: c(0), start: '08:00', end: '09:40', repeat: 'weekly', until: termEnd }),
    ev({ title: '机电一体化', place: '实验楼 B204', date: c(1), start: '10:00', end: '11:40', repeat: 'weekly', until: termEnd }),
    ev({ title: '工程材料', place: '教学楼 C105', date: c(2), start: '14:00', end: '15:40', repeat: 'weekly', until: termEnd }),
    ev({ title: '弹性力学', place: '教学楼 A210', date: c(3), start: '08:00', end: '09:40', repeat: 'weekly', until: termEnd }),
    ev({ title: '自动控制原理', place: '教学楼 A302', date: c(3), start: '14:00', end: '15:40', repeat: 'weekly', until: termEnd }),
    ev({ title: '羽毛球', place: '东区体育馆', date: c(4), start: '16:00', end: '17:30', repeat: 'weekly', until: termEnd }),
    ev({ title: '背单词', date: d(-10), start: '22:30', end: '23:00', repeat: 'daily' }),
    ev({ title: '复习自动控制原理', place: '图书馆 3 楼', date: d(0), start: '09:30', end: '11:00' }),
    ev({ title: '机电项目组会', place: '实验楼 B204', date: d(0), start: '14:00', end: '16:00', remind: 15 }),
    ev({ title: '社团例会', place: '学生活动中心', date: d(2), start: '19:00', end: '20:30' }),
  ]

  const tk = (title: string, due: string | null, doneAt: number | null = null): Task => ({
    id: uid(),
    ...base,
    title,
    due,
    done: doneAt != null,
    doneAt,
    remindAt: null,
  })

  const tasks: Task[] = [
    tk('工程材料 第 5 章课后习题', d(1)),
    tk('交机电项目 D 部分图纸', d(5)),
    tk('自控第 4 章根轨迹作业', d(3)),
    tk('给导员交请假条', d(-1)),
    tk('取快递', null),
    tk('洗衣服', null, now - 2 * H),
    tk('买牙膏', null, now - 26 * H),
  ]

  // 过去四周的睡眠，偶尔午睡
  const r = rng(20261129)
  const sleeps: Sleep[] = []
  for (let i = 27; i >= 0; i--) {
    const wakeDay = addDays(today, -i)
    const weekend = wakeDay.getDay() === 0 || wakeDay.getDay() === 6
    const bed = wakeDay.getTime() - 40 * M + Math.round(r() * 130) * M // 前一天 23:20 – 01:30
    const wake = wakeDay.getTime() + 7 * H + Math.round(r() * 100) * M + (weekend ? 40 * M : 0)
    if (wake < now) sleeps.push({ id: uid(), ...base, start: bed, end: wake })
    if (i > 0 && r() < 0.25) {
      const ns = wakeDay.getTime() + 13 * H + 10 * M + Math.round(r() * 30) * M
      sleeps.push({ id: uid(), ...base, start: ns, end: ns + (25 + Math.round(r() * 25)) * M })
    }
  }

  const nt = (daysAgo: number, hour: number, title: string, body: string, tags: string[]): Note => ({
    id: uid(),
    ...base,
    title,
    body,
    tags,
    images: [],
    date: addDays(today, -daysAgo).getTime() + Math.round(hour * 60) * M,
  })

  const notes: Note[] = [
    nt(0, 12.3, '组会前', '下午组会要讲 D 部分的进度。底盘基本沿用原来的，只改了传感器支架的位置，打印件的孔留了 0.3 的余量。\n\n还差电机座的图没画完，争取组会前把三视图导出来。', ['机电']),
    nt(2, 23.5, '这周睡得还行', '连着三天一点前睡了。晚上不刷手机之后，早上八点起来也没那么难受。\n\n下周试试十二点半前睡。', ['作息']),
    nt(5, 21, '图书馆', '周末的图书馆人比想象中多，三楼靠窗的位置很难抢。把根轨迹那一章重新过了一遍，画图的规则总算顺下来了。', ['学习']),
    nt(9, 18.2, '羽毛球', '打了一个半小时，手感慢慢回来了。反手还是很差，下次多练高远球。', ['运动']),
    nt(13, 22, '期中之后', '期中考完松了一口气。接下来要把机电项目的图纸和几门课的作业排一排，不能再拖到截止前一天。', ['学习', '机电']),
  ]

  await db.transaction('rw', [db.events, db.tasks, db.sleeps, db.notes], async () => {
    await db.events.bulkAdd(events)
    await db.tasks.bulkAdd(tasks)
    await db.sleeps.bulkAdd(sleeps)
    await db.notes.bulkAdd(notes)
  })
  notifyChange()
}

import { db, notifyChange, uid, type Note, type Task } from '../db'

/* ======================================================================
 * 入门内容：一条待办“在「感想」里学习如何操作”，加一篇《TTDairy 怎么用》
 * - 每个账号只加一次：id 由账号 id 算出来，换设备也是同一个 id，不会重复；
 *   删掉后云端留着删除记录，也不会再加回来
 * - 没登录的设备也加一次；登录时这两条本机的会被丢掉，换成账号自己的那份
 * ==================================================================== */

export const STARTER_TASK = '在「感想」里学习如何操作'
const NOTE_TITLE = 'TTDairy 怎么用'
const NOTE_BODY = `今天
打开就是你的一天：今天的日程、待办和睡觉按钮都在这一页。
右上角的 + 可以加日程、待办，或者补录睡眠。
左上角点击头像进入「我的」

记录
· 日程：有开始和结束时间，可以按天、周、月重复；日 / 周 / 月三种视图随时切换。
· 任务：一句话就是一个待办，截止日可填可不填，有截止日的任务会出现在日历上。
· 作息：睡前点「睡觉」，醒来点「起床」。白天 10 点到 19 点之间开始的算午睡。下面的周、月图表能看平均睡了多久、几点睡几点起。

感想
写日记的地方，可以加图片和标签。
标签代替文件夹，点列表上面的标签就只看这一类。
写的时候自动保存，空白的离开后自动丢掉。
写完点右上角「发到时刻」，可以分享给朋友之间的小圈。

朋友
在「好友」里搜朋友的用户名加好友，对方同意后就能互相看到作息。
点好友进入主页，每一晚的睡眠都可以评价一次（可以改选或取消）。
「时刻」像朋友圈，只有好友能看到，可以点赞、评论。

专注和碎碎念
「今天」页最下面，「睡觉」左边是「专注」。开始专注后按钮变成「休息」和「分心碎碎念」，每段专注都会记下来，上面显示今天一共专注了多久。
睡觉后按钮变成「失眠碎碎念」和「起床」。
脑子里冒出事情时点碎碎念：写下在想什么，再回答紧急吗、重要吗，点右上角绿色的 √ 存好。
存下的碎碎念在「感想」左上角切到「碎碎念」查看，按紧急和重要分成四格。处理完勾掉，点开可以改、换格子或者转成待办。碎碎念和专注只有自己能看到。

更新
「我的」→「更新公告」里能看到每个版本改了什么。有新版本时头像上会出现小红点，App 会在后台自己更新，下次打开就是新版。

小技巧
· 忘了点「睡觉」：早上首页会提示补录；也可以在作息里点「补录」把时间补上。
· 点错了「睡觉」：一分钟内点「起床」，这次记录就自动取消。
· 重复的日程只想删一次：在日历上点开那一天的日程，删除时选「只删除这一次」。
· 登录后会自动同步，换手机、换电脑数据都在；没网时照常用，联网后自己会传上去。
· 点错了「专注」：一分钟内点「休息」，这次专注就自动取消。
· 这篇说明看完可以删掉，不会再出现。`

/** 把一段文字算成固定的 uuid 样子的 id（同一账号每台设备算出来都一样） */
function stableId(text: string) {
  let out = ''
  for (let k = 0; k < 4; k++) {
    let h = (0x811c9dc5 ^ (k * 0x9e3779b9)) >>> 0
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i)
      h = Math.imul(h, 0x01000193) >>> 0
    }
    // 再搅一下，让 4 段差别更大
    h = (h ^ (h >>> 15)) >>> 0
    h = Math.imul(h, 0x2c1b3c6d) >>> 0
    h = (h ^ (h >>> 12)) >>> 0
    out += h.toString(16).padStart(8, '0')
  }
  const v = out.split('')
  v[12] = '5' // 版本位
  v[16] = '89ab'[parseInt(v[16], 16) & 3] // 变体位
  const s = v.join('')
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`
}

const ids = (userId: string) => ({
  task: stableId(`ttdairy:starter-task:${userId}`),
  note: stableId(`ttdairy:starter-note:${userId}`),
})

const LOCAL_KEY = 'ttd-starter-local' // 没登录时加的那两条的 id
const doneKey = (userId: string) => `ttd-starter-${userId}`

const ls = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v)
    } catch {
      /* ignore */
    }
  },
}

async function put(taskId: string, noteId: string) {
  const now = Date.now()
  const base = { createdAt: now, updatedAt: now, deleted: 0 as const, dirty: 1 as const }
  const task: Task = { id: taskId, ...base, title: STARTER_TASK, due: null, done: false, doneAt: null, remindAt: null }
  // 说明放在最前面：时间比现在早一点点，新写的感想会排在它上面
  const note: Note = { id: noteId, ...base, title: NOTE_TITLE, body: NOTE_BODY, tags: ['说明'], images: [], date: now - 1000 }
  await db.transaction('rw', db.tasks, db.notes, async () => {
    if (!(await db.tasks.get(taskId))) await db.tasks.add(task)
    if (!(await db.notes.get(noteId))) await db.notes.add(note)
  })
  notifyChange()
}

/** 没登录时：这台设备加一次 */
export async function ensureLocalStarter() {
  if (ls.get(LOCAL_KEY)) return
  const t = uid()
  const n = uid()
  ls.set(LOCAL_KEY, JSON.stringify([t, n]))
  await put(t, n)
}

/** 第一次登录前：把没登录时加的那两条从本机删掉（账号会有自己的一份） */
export async function dropLocalStarter() {
  const raw = ls.get(LOCAL_KEY)
  if (!raw) return
  try {
    const [t, n] = JSON.parse(raw) as string[]
    await db.tasks.delete(t)
    await db.notes.delete(n)
  } catch {
    /* ignore */
  }
}

/**
 * 登录后、完整同步过一次之后调用：账号里还没有就加上。
 * 必须在拉取完成后调用，否则可能把别的设备上已经删掉的又加回来。
 */
export async function ensureAccountStarter(userId: string) {
  if (ls.get(doneKey(userId))) return
  const { task, note } = ids(userId)
  await put(task, note)
  ls.set(doneKey(userId), '1')
}

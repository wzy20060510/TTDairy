/**
 * 更新公告：每次发版在最前面加一条。
 * 打包时会生成网站上的 updates.json，App 读它来判断有没有新版本、显示公告。
 * 这个文件不能引用浏览器里才有的东西（vite.config.ts 也会读它）。
 */

export interface Release {
  version: string
  date: string // YYYY-MM-DD
  items: string[]
  /** 旧版本的合并简介：不算“新公告”，不亮红点 */
  summary?: boolean
}

/**
 * 这一版网页代码需要的安装包（原生部分）最低版本。
 * 只有改了原生的东西（新插件、权限、图标、Capacitor 升级、capacitor.config.json）才改成当前版本号；
 * 装着更老安装包的手机会提示“下载新安装包”，而不是热更新。
 */
export const NATIVE_REQUIRED = '0.3.0'

export const RELEASES: Release[] = [
  {
    version: '0.3.1',
    date: '2026-12-02',
    items: ['修复网页版和 iPhone 桌面版一直停在旧版本、换不上新版的问题。现在打开后会自动换到最新版。'],
  },
  {
    version: '0.3.0',
    date: '2026-12-01',
    items: [
      '「今天」页下面新加「专注」按钮：开始专注后变成「休息」和「分心碎碎念」，每段专注都会记下来，上面显示今天一共专注了多久。',
      '睡觉时多了「失眠碎碎念」。睡不着、走神时把念头写下来。',
      '「感想」左上角可以切换到「碎碎念」：按紧急和重要分成四格，处理完勾掉，也能改、换格子或者转成待办。',
      '「记录」页点 ＋ 可以选新建日程、任务，或者补录睡眠。',
      '「我的」里新加「更新公告」。以后有新版本，头像上会出现小红点；安装包版会在后台自动更新，不用再重新下载安装包（这一次还需要手动装一次）。',
    ],
  },
  {
    version: '0.1–0.2',
    date: '2026-11-30',
    summary: true,
    items: [
      '日程、任务、作息、感想四种记录，离线也能用，登录后自动同步到云端。',
      '个人资料（用户名、昵称、生日祝福）、头像、5 套配色和深色模式。',
      '「朋友」：加好友、发时刻、点赞评论、给好友的睡眠打评价。',
      '分享安装说明页，鸿蒙 / 安卓安装包。',
    ],
  },
]

/** 比较版本号 0.3.0 / 0.10.2；返回正数表示 a 更新 */
export function cmpVer(a: string, b: string) {
  const pa = a.split('.').map((x) => parseInt(x, 10) || 0)
  const pb = b.split('.').map((x) => parseInt(x, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d
  }
  return 0
}

/** 网站地址（安装包里读更新信息、下载新包都从这里） */
export const SITE = 'https://wzy20060510.github.io/TTDairy/'

/** 网站上 updates.json 的格式 */
export interface UpdateInfo {
  version: string // 最新网页版本
  native: string // 需要的安装包最低版本
  bundle: string // 热更新包（相对网站根目录）
  apk: string[] // 新安装包下载地址，按速度排好，第一个最快
  releases: Release[]
}

import { useMemo, useState } from 'react'
import { ILeft, IRight } from '../components/Icons'
import { SleepBlock } from '../components/rows'
import { useSheet } from '../components/sheets'
import { Seg } from '../components/ui'
import { useSleeps, type Sleep } from '../db'
import { addDays, durText, hm, md, parseYmd, startOfWeek, useNow, WD, weekdayName, ymd } from '../lib/date'
import { dayStats, isNap, sleepDay, summary, type DayStat } from '../lib/sleep'

const H = 3600000

/** 周 / 月范围：切换、前后翻 */
export function useSleepRange(today: string) {
  const [mode, setMode] = useState<'week' | 'month'>('week')
  const [anchor, setAnchor] = useState(today)
  const a = parseYmd(anchor)

  const days = useMemo(() => {
    if (mode === 'week') return Array.from({ length: 7 }, (_, i) => ymd(addDays(startOfWeek(a), i)))
    const n = new Date(a.getFullYear(), a.getMonth() + 1, 0).getDate()
    return Array.from({ length: n }, (_, i) => ymd(new Date(a.getFullYear(), a.getMonth(), i + 1)))
  }, [mode, anchor]) // eslint-disable-line

  const step = (dir: 1 | -1) =>
    setAnchor(mode === 'week' ? ymd(addDays(a, 7 * dir)) : ymd(new Date(a.getFullYear(), a.getMonth() + dir, 1)))

  let label: string
  if (mode === 'week') {
    const s = parseYmd(days[0])
    const e = parseYmd(days[6])
    label = `${md(s)} – ${s.getMonth() === e.getMonth() ? e.getDate() + '日' : md(e)}`
  } else label = `${a.getFullYear()}年${a.getMonth() + 1}月`
  return { mode, setMode, days, step, label, hasToday: days.includes(today), toToday: () => setAnchor(today) }
}

export function RangeToolbar({ r }: { r: ReturnType<typeof useSleepRange> }) {
  return (
    <div className="toolbar">
      <Seg
        size="sm"
        label="统计范围"
        options={[
          { value: 'week', label: '周' },
          { value: 'month', label: '月' },
        ]}
        value={r.mode}
        onChange={r.setMode}
      />
      <span className="grow" />
      {!r.hasToday && (
        <button className="btn ghost sm" onClick={r.toToday}>
          本{r.mode === 'week' ? '周' : '月'}
        </button>
      )}
      <div className="navgrp">
        <button className="icon-btn" aria-label="上一段" onClick={() => r.step(-1)}>
          <ILeft size={18} />
        </button>
        <span className="nav-label">{r.label}</span>
        <button className="icon-btn" aria-label="下一段" onClick={() => r.step(1)}>
          <IRight size={18} />
        </button>
      </div>
    </div>
  )
}

export function SleepStats({ sum }: { sum: ReturnType<typeof summary> }) {
  return (
    <div className="stats">
      <div className="stat">
        <span>平均夜间睡眠</span>
        <b>{sum.avgNight != null ? durText(sum.avgNight) : '—'}</b>
      </div>
      <div className="stat">
        <span>平均入睡</span>
        <b>{sum.avgBed ?? '—'}</b>
      </div>
      <div className="stat">
        <span>平均起床</span>
        <b>{sum.avgWake ?? '—'}</b>
      </div>
      <div className="stat">
        <span>午睡</span>
        <b>{sum.naps} 次</b>
      </div>
    </div>
  )
}

export default function SleepView() {
  const now = useNow(30000)
  const today = ymd(new Date(now))
  const sleeps = useSleeps() ?? []
  const { open, node } = useSheet()
  const r = useSleepRange(today)
  const { days, mode } = r

  const stats = useMemo(() => dayStats(sleeps, days), [sleeps, days])
  const sum = useMemo(() => summary(sleeps, days), [sleeps, days])

  const groups = useMemo(() => {
    const set = new Set(days)
    const list = sleeps.filter((s) => s.end != null && set.has(sleepDay(s))).sort((x, y) => y.start - x.start)
    const m = new Map<string, Sleep[]>()
    for (const s of list) m.set(sleepDay(s), [...(m.get(sleepDay(s)) ?? []), s])
    return [...m.entries()]
  }, [sleeps, days])

  return (
    <>
      <SleepBlock
        sleeps={sleeps}
        now={now}
        onEdit={(s) => open({ kind: 'sleep', sleep: s })}
        onBackfill={(d) => open({ kind: 'sleep', defaults: d })}
      />

      <RangeToolbar r={r} />

      <SleepStats sum={sum} />

      <SleepChart stats={stats} today={today} mode={mode} />

      <section className="sec">
        <div className="sec-head">
          <h2 className="label">记录</h2>
          <button className="text-btn" onClick={() => open({ kind: 'sleep' })}>
            补录
          </button>
        </div>
        {groups.length === 0 && <div className="empty">这段时间没有睡眠记录。</div>}
        {groups.map(([day, list]) => {
          const dt = parseYmd(day)
          return (
            <div key={day}>
              <h3 className="day-label">
                {md(dt)} {weekdayName(dt)}
              </h3>
              {list.map((s) => (
                <button key={s.id} className="sleep-row" onClick={() => open({ kind: 'sleep', sleep: s })}>
                  <span className="grow">
                    {hm(s.start)} – {hm(s.end!)}
                  </span>
                  {isNap(s) && <span className="tag-nap">午睡</span>}
                  <span className="dur">{durText(s.end! - s.start)}</span>
                </button>
              ))}
            </div>
          )
        })}
      </section>
      {node}
    </>
  )
}

/* 每天一根柱：夜间睡眠在下，午睡叠在上面，中间留 2px 缝 */
export function SleepChart({ stats, today, mode }: { stats: DayStat[]; today: string; mode: 'week' | 'month' }) {
  const [active, setActive] = useState<number | null>(null)
  const maxH = Math.max(10, ...stats.map((s) => (s.night + s.nap) / H))
  const top = Math.ceil(maxH / 2) * 2
  const ticks = [4, 8, 12, 16].filter((t) => t < top)
  const n = stats.length
  const gap = mode === 'week' ? 12 : 3
  const lastDate = parseYmd(stats[n - 1].day).getDate()

  return (
    <figure className="chart" aria-label="每天睡眠时长柱状图，下方记录列表里有每一段的具体时间">
      <div className="chart-legend" aria-hidden="true">
        <span>
          <i className="lg night" />
          夜间睡眠
        </span>
        <span>
          <i className="lg nap" />
          午睡
        </span>
      </div>
      <div className="chart-plot" onMouseLeave={() => setActive(null)}>
        <div className="gl base" style={{ bottom: 0 }}>
          <span>0</span>
        </div>
        {ticks.map((t) => (
          <div key={t} className="gl" style={{ bottom: `${(t / top) * 100}%` }}>
            <span>{t}h</span>
          </div>
        ))}
        <div className={'bars' + (active != null ? ' has-active' : '')} style={{ gap }}>
          {stats.map((s, i) => {
            const nh = s.night / H
            const ph = s.nap / H
            const dt = parseYmd(s.day)
            const desc =
              nh + ph === 0
                ? '没有记录'
                : [nh > 0 ? `夜间 ${durText(s.night)}` : '', ph > 0 ? `午睡 ${durText(s.nap)}` : ''].filter(Boolean).join('，')
            return (
              <button
                key={s.day}
                className={'bar-col' + (active === i ? ' active' : '')}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                onClick={() => setActive(active === i ? null : i)}
                aria-label={`${md(dt)}：${desc}`}
              >
                <span className="bar" style={{ maxWidth: mode === 'week' ? 28 : 14 }}>
                  {ph > 0 && <span className="seg-nap" style={{ height: `${(ph / top) * 100}%` }} />}
                  {nh > 0 && <span className={'seg-night' + (ph > 0 ? '' : ' top')} style={{ height: `${(nh / top) * 100}%` }} />}
                </span>
                {active === i && (
                  <span className={'tip' + (i < 2 ? ' l' : i > n - 3 ? ' r' : '')} role="tooltip">
                    <b>
                      {md(dt)} 周{WD[dt.getDay()]}
                    </b>
                    {nh + ph === 0 ? (
                      <span>没有记录</span>
                    ) : (
                      <>
                        {nh > 0 && <span>夜间 {durText(s.night)}</span>}
                        {ph > 0 && <span>午睡 {durText(s.nap)}</span>}
                      </>
                    )}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>
      <div className="chart-x" style={{ gap }} aria-hidden="true">
        {stats.map((s) => {
          const dt = parseYmd(s.day)
          const d = dt.getDate()
          const text = mode === 'week' ? WD[dt.getDay()] : [1, 5, 10, 15, 20, 25, lastDate].includes(d) ? String(d) : ''
          return (
            <span key={s.day} className={s.day === today ? 'on' : ''}>
              {text}
            </span>
          )
        })}
      </div>
    </figure>
  )
}

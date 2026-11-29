import { IPlus } from '../components/Icons'
import { useSheet } from '../components/sheets'
import { Seg } from '../components/ui'
import { go } from '../lib/nav'
import Schedule from './Schedule'
import SleepView from './SleepView'
import TasksView from './TasksView'

type Tab = 'schedule' | 'tasks' | 'sleep'

const TABS: { value: Tab; label: string }[] = [
  { value: 'schedule', label: '日程' },
  { value: 'tasks', label: '任务' },
  { value: 'sleep', label: '作息' },
]

export default function Record({ sub }: { sub?: string }) {
  const tab: Tab = sub === 'tasks' || sub === 'sleep' ? sub : 'schedule'
  const { open, node } = useSheet()

  const add = () => {
    if (tab === 'schedule') open({ kind: 'event', props: {} })
    else if (tab === 'tasks') open({ kind: 'task' })
    else open({ kind: 'sleep' })
  }

  return (
    <div className="page tight">
      <header className="rec-head">
        <div className="page-head" style={{ alignItems: 'center' }}>
          <h1 className="h1 sm">记录</h1>
          <button
            className="fab"
            aria-label={tab === 'schedule' ? '新建日程' : tab === 'tasks' ? '新建待办' : '补录睡眠'}
            onClick={add}
          >
            <IPlus size={20} sw={2} />
          </button>
        </div>
        <div className="rec-seg">
          <Seg options={TABS} value={tab} onChange={(v) => go('#/record/' + v)} full label="记录类型" />
        </div>
      </header>
      {tab === 'schedule' ? <Schedule /> : tab === 'tasks' ? <TasksView /> : <SleepView />}
      {node}
    </div>
  )
}

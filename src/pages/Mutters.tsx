import { useMemo, useState } from 'react'
import { ICheck, IDown } from '../components/Icons'
import { QUADS, SOURCE_LABEL, inQuad } from '../components/mutter'
import { Sheet, Seg } from '../components/ui'
import { MuttersDB, TasksDB, useMutters, type Mutter } from '../db'
import { hm, md } from '../lib/date'
import { NotesTitle } from '../components/NotesTitle'

/** 感想 → 碎碎念：四象限。这里不能新建，只能勾掉、改、转成待办 */
export default function Mutters() {
  const mutters = useMutters()
  const [showDone, setShowDone] = useState(false)
  const [editing, setEditing] = useState<Mutter | null>(null)

  const open = useMemo(() => (mutters ?? []).filter((m) => !m.done).sort((a, b) => b.createdAt - a.createdAt), [mutters])
  const done = useMemo(
    () => (mutters ?? []).filter((m) => m.done).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)),
    [mutters],
  )

  return (
    <div className="page tight">
      <header className="page-head" style={{ alignItems: 'center' }}>
        <NotesTitle active="mutters" />
      </header>

      {mutters && mutters.length === 0 && (
        <div className="empty">
          还没有碎碎念。睡不着、或者专注时走神，点「今天」页下面的「失眠碎碎念」「分心碎碎念」，把念头倒出来，它们会按紧急和重要放在这里。
        </div>
      )}

      <div className="quads">
        {QUADS.map((q, i) => {
          const items = open.filter((m) => inQuad(m, q))
          return (
            <section key={q.title} className={'quad q' + i} aria-label={q.title}>
              <div className="quad-head">
                <b>{q.title}</b>
                <span>
                  {q.hint}
                  {items.length ? ` · ${items.length}` : ''}
                </span>
              </div>
              {items.length === 0 && <div className="quad-empty">空</div>}
              {items.map((m) => (
                <MutterRow key={m.id} m={m} onOpen={() => setEditing(m)} />
              ))}
            </section>
          )
        })}
      </div>

      {done.length > 0 && (
        <section className="sec" style={{ marginTop: 16 }}>
          <button className="done-toggle" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
            已处理 {done.length}
            <span style={{ display: 'inline-flex', transform: showDone ? 'rotate(180deg)' : undefined }}>
              <IDown size={16} />
            </span>
          </button>
          {showDone && (
            <div className="done-list">
              {done.map((m) => (
                <MutterRow key={m.id} m={m} onOpen={() => setEditing(m)} />
              ))}
            </div>
          )}
        </section>
      )}

      {editing && <MutterEditSheet m={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

const when = (t: number) => `${md(new Date(t))} ${hm(t)}`

function MutterRow({ m, onOpen }: { m: Mutter; onOpen: () => void }) {
  const meta = m.done
    ? m.taskId
      ? '已转成待办'
      : `已处理 · ${when(m.doneAt ?? m.updatedAt)}`
    : `${SOURCE_LABEL[m.source]} · ${when(m.createdAt)}`
  return (
    <div className={'mrow' + (m.done ? ' done' : '')}>
      <button
        className="check"
        aria-pressed={m.done}
        aria-label={(m.done ? '放回四象限：' : '标记为已处理：') + m.text}
        onClick={() => MuttersDB.update(m.id, { done: !m.done, doneAt: m.done ? null : Date.now() })}
      >
        <span className="box">{m.done && <ICheck size={11} sw={3.5} />}</span>
      </button>
      <button className="mrow-text" onClick={onOpen}>
        <span>{m.text}</span>
        <span className="mrow-meta">{meta}</span>
      </button>
    </div>
  )
}

const YN_U = [
  { value: 'y', label: '紧急' },
  { value: 'n', label: '不紧急' },
] as const
const YN_I = [
  { value: 'y', label: '重要' },
  { value: 'n', label: '不重要' },
] as const

/** 改文字、换象限、转成待办 */
function MutterEditSheet({ m, onClose }: { m: Mutter; onClose: () => void }) {
  const [text, setText] = useState(m.text)
  const [urgent, setUrgent] = useState(m.urgent)
  const [important, setImportant] = useState(m.important)
  const valid = text.trim() !== ''

  const save = async () => {
    if (!valid) return
    await MuttersDB.update(m.id, { text: text.trim(), urgent, important })
    onClose()
  }
  const toTask = async () => {
    if (!valid) return
    const taskId = await TasksDB.add({ title: text.trim(), due: null, done: false, doneAt: null, remindAt: null })
    await MuttersDB.update(m.id, { text: text.trim(), urgent, important, done: true, doneAt: Date.now(), taskId })
    onClose()
  }

  return (
    <Sheet title="碎碎念" onClose={onClose} onSave={save} saveDisabled={!valid}>
      <p className="hint" style={{ margin: 0 }}>
        {SOURCE_LABEL[m.source]}碎碎念 · {when(m.createdAt)}
      </p>
      <textarea aria-label="碎碎念内容" value={text} onChange={(e) => setText(e.target.value)} style={{ minHeight: 96 }} />
      <div className="field">
        <span className="flabel">紧急吗</span>
        <Seg options={[...YN_U]} value={urgent ? 'y' : 'n'} onChange={(v) => setUrgent(v === 'y')} full label="紧急吗" />
      </div>
      <div className="field">
        <span className="flabel">重要吗</span>
        <Seg options={[...YN_I]} value={important ? 'y' : 'n'} onChange={(v) => setImportant(v === 'y')} full label="重要吗" />
      </div>
      {m.taskId ? (
        <p className="hint">已经转成过待办，在「记录 → 任务」里能找到。</p>
      ) : (
        <div>
          <button className="btn" disabled={!valid} onClick={toTask}>
            转成待办
          </button>
          <p className="hint" style={{ marginTop: 6 }}>
            会在「记录 → 任务」里新建一条待办，这条碎碎念收进“已处理”。
          </p>
        </div>
      )}
    </Sheet>
  )
}

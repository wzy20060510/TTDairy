import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MuttersDB, type Mutter, type MutterSource } from '../db'
import { isEnter } from '../lib/keys'
import { ICheck, IClose } from './Icons'
import { usePageLock } from './ui'

export const SOURCE_LABEL: Record<MutterSource, string> = { insomnia: '失眠', distract: '分心' }

/** 四象限，顺序就是画出来的位置：左上、右上、左下、右下 */
export const QUADS = [
  { important: true, urgent: true, title: '重要且紧急', hint: '先做' },
  { important: true, urgent: false, title: '重要不紧急', hint: '找时间好好做' },
  { important: false, urgent: true, title: '紧急不重要', hint: '快速搞定' },
  { important: false, urgent: false, title: '不紧急不重要', hint: '放一放' },
] as const

export const inQuad = (m: Pick<Mutter, 'important' | 'urgent'>, q: (typeof QUADS)[number]) =>
  m.important === q.important && m.urgent === q.urgent

/** 回答完三个问题后回一句话。键：重要 + 紧急，各用 1 / 0 */
const REPLIES: Record<MutterSource, Record<string, string>> = {
  insomnia: {
    '11': '这件事确实要紧，我记下了。明天一起来先处理它，现在先养好精神吧！',
    '10': '好的，这件重要的事我帮你好好记住了，等你不忙的时候再处理吧！',
    '01': '记下啦，明天顺手把它解决掉就好，不值得为它熬夜。',
    '00': '嗯嗯，它已经被我收起来了，放下手机，闭上眼睛吧～',
  },
  distract: {
    '11': '这件事又急又要紧，要不要先休息一下，把它处理掉？',
    '10': '好的，这件重要的事我帮你好好记住了，等你不忙的时候再处理吧！',
    '01': '记下了，专注结束后花几分钟快速搞定它。',
    '00': '已经帮你收好了，安心回到眼前的事吧！',
  },
}
const replyFor = (src: MutterSource, important: boolean, urgent: boolean) =>
  REPLIES[src][`${important ? 1 : 0}${urgent ? 1 : 0}`]

/**
 * 碎碎念弹窗：一次问一个问题，答过的留在上面、还能改。
 * 右上角红 x 放弃、绿 √ 保存，都要再确认一次；三个问题都答完 √ 才能点。
 */
export function MutterSheet({ source, onClose }: { source: MutterSource; onClose: () => void }) {
  usePageLock()
  const [text, setText] = useState('')
  const [step, setStep] = useState(0) // 已经走到第几个问题（0 = 只问了“在想什么”）
  const [urgent, setUrgent] = useState<boolean | null>(null)
  const [important, setImportant] = useState<boolean | null>(null)
  const [ask, setAsk] = useState<null | 'close' | 'save'>(null)
  const [saving, setSaving] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)

  const ready = text.trim() !== '' && urgent != null && important != null
  const title = SOURCE_LABEL[source] + '碎碎念'

  // 出新问题时滚到最下面
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [step])

  // 什么都没写时，x 直接关；写了东西才要确认
  const tryClose = () => (text.trim() || urgent != null ? setAsk('close') : onClose())
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (ask) setAsk(null)
      else tryClose()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })

  const confirmText = () => {
    if (text.trim() && step === 0) setStep(1)
  }
  const pickUrgent = (v: boolean) => {
    setUrgent(v)
    if (step < 2) setStep(2)
  }
  const pickImportant = (v: boolean) => {
    setImportant(v)
    if (step < 3) setStep(3)
  }

  const save = async () => {
    if (!ready || saving) return
    setSaving(true)
    await MuttersDB.add({
      text: text.trim(),
      urgent: urgent!,
      important: important!,
      source,
      done: false,
      doneAt: null,
      taskId: null,
    })
    onClose()
  }

  return createPortal(
    <div className="sheet-backdrop">
      <div className="sheet mutter" role="dialog" aria-modal="true" aria-label={title}>
        <div className="mutter-head">
          <h2>{title}</h2>
          <div className="mutter-acts">
            <button className="round-btn no" aria-label="放弃这条碎碎念" onClick={tryClose}>
              <IClose size={20} sw={2.4} />
            </button>
            <button
              className="round-btn yes"
              aria-label="保存这条碎碎念"
              disabled={!ready}
              title={ready ? undefined : '三个问题都回答完才能保存'}
              onClick={() => setAsk('save')}
            >
              <ICheck size={20} sw={2.6} />
            </button>
          </div>
        </div>
        <div className="sheet-body mutter-body">
          <p className="mq">你在想什么？</p>
          <div className="ma-row">
            <textarea
              rows={2}
              placeholder="随便写，写下来就不用一直记着了"
              aria-label="你在想什么"
              value={text}
              autoFocus
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (isEnter(e) && !e.shiftKey && step === 0) {
                  e.preventDefault()
                  confirmText()
                }
              }}
            />
            {step === 0 && (
              <button className="btn solid sm" disabled={!text.trim()} onClick={confirmText}>
                确定
              </button>
            )}
          </div>

          {step >= 1 && (
            <>
              <p className="mq">这件事很紧急吗？</p>
              <Choice value={urgent} yes="紧急" no="不紧急" onPick={pickUrgent} label="紧急吗" />
            </>
          )}
          {step >= 2 && (
            <>
              <p className="mq">这件事很重要吗？</p>
              <Choice value={important} yes="重要" no="不重要" onPick={pickImportant} label="重要吗" />
            </>
          )}
          {step >= 3 && urgent != null && important != null && (
            <div className="mreply" role="status">
              <p>{replyFor(source, important, urgent)}</p>
              {!text.trim() && <p className="hint warn">上面还没写内容哦。</p>}
              {ready && <p className="hint">点右上角绿色的 √ 存进「感想 → 碎碎念」。</p>}
            </div>
          )}
          <div ref={endRef} />
        </div>

        {ask && (
          <div className="confirm-layer" onClick={() => setAsk(null)}>
            <div className="confirm-box" role="alertdialog" aria-label="确认" onClick={(e) => e.stopPropagation()}>
              <p>{ask === 'close' ? '放弃这条碎碎念？写的内容不会保存。' : '把它存进碎碎念？'}</p>
              <div className="confirm-btns">
                <button className="btn sm ghost" onClick={() => setAsk(null)}>
                  {ask === 'close' ? '继续写' : '再想想'}
                </button>
                {ask === 'close' ? (
                  <button className="btn sm danger-solid" onClick={onClose}>
                    放弃
                  </button>
                ) : (
                  <button className="btn sm ok-solid" disabled={saving} onClick={save}>
                    保存
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

function Choice({
  value,
  yes,
  no,
  onPick,
  label,
}: {
  value: boolean | null
  yes: string
  no: string
  onPick: (v: boolean) => void
  label: string
}) {
  return (
    <div className="mchoice" role="radiogroup" aria-label={label}>
      {[true, false].map((v) => (
        <button key={String(v)} role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onPick(v)}>
          {v ? yes : no}
        </button>
      ))}
    </div>
  )
}

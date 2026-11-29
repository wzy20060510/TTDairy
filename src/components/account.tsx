import { useEffect, useState } from 'react'
import { isEnter } from '../lib/keys'
import { sendCode, verifyCode, verifyLink } from '../lib/supabase'
import { resolveMerge, useSync } from '../lib/sync'
import { Field, Sheet } from './ui'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** 邮箱验证码登录；第一次用会自动注册 */
export function LoginSheet({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [cool, setCool] = useState(0)

  useEffect(() => {
    if (cool <= 0) return
    const t = setTimeout(() => setCool((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [cool])

  const mail = email.trim().toLowerCase()
  const send = async () => {
    if (!EMAIL_RE.test(mail)) return setErr('邮箱格式不对')
    setBusy(true)
    setErr('')
    const e = await sendCode(mail)
    setBusy(false)
    if (e) return setErr(e)
    setStep('code')
    setCode('')
    setCool(60)
  }
  const verify = async () => {
    const raw = code.trim()
    const isLink = /https?:|token=|token%3D/i.test(raw)
    const c = raw.replace(/\s/g, '')
    if (!isLink && !/^\d{6,10}$/.test(c)) return setErr('请填邮件里的那串数字，或者粘贴邮件里的登录链接')
    setBusy(true)
    setErr('')
    const e = isLink ? await verifyLink(raw) : await verifyCode(mail, c)
    setBusy(false)
    if (e) return setErr(e)
    onClose()
  }

  return (
    <Sheet title="登录 / 注册" onClose={onClose}>
      {step === 'email' ? (
        <>
          <Field label="邮箱" hint="第一次登录会自动注册。登录后，日程、待办、作息和感想会同步到云端，换设备也能看到。">
            <input
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              autoFocus
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => isEnter(e) && !busy && send()}
            />
          </Field>
          {err && <p className="hint warn">{err}</p>}
          <button className="btn solid" disabled={busy} onClick={send}>
            {busy ? '正在发送……' : '发送验证码'}
          </button>
        </>
      ) : (
        <>
          <p className="hint">
            邮件已经发到 <b style={{ color: 'var(--ink)' }}>{mail}</b>，没收到的话看看垃圾邮件。
          </p>
          <Field
            label="验证码"
            hint="如果邮件里只有一个“Sign in”按钮、没有数字：右键（手机上长按）按钮，复制链接地址，粘贴到这里。不要直接点它。"
          >
            <input
              autoComplete="one-time-code"
              placeholder="邮件里的数字，或粘贴登录链接"
              value={code}
              autoFocus
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => isEnter(e) && !busy && verify()}
            />
          </Field>
          {err && <p className="hint warn">{err}</p>}
          <button className="btn solid" disabled={busy} onClick={verify}>
            {busy ? '正在登录……' : '登录'}
          </button>
          <div className="inline" style={{ justifyContent: 'space-between' }}>
            <button className="text-btn" disabled={cool > 0 || busy} onClick={send}>
              {cool > 0 ? `重新发送（${cool} 秒）` : '重新发送'}
            </button>
            <button
              className="text-btn"
              onClick={() => {
                setStep('email')
                setErr('')
              }}
            >
              换个邮箱
            </button>
          </div>
        </>
      )}
    </Sheet>
  )
}

/** 第一次登录、本机已经有数据时：合并进账号，还是丢掉本机的 */
export function MergeDialog() {
  const { askMerge } = useSync()
  const [busy, setBusy] = useState(false)
  if (askMerge == null) return null
  const pick = async (c: 'merge' | 'discard') => {
    setBusy(true)
    await resolveMerge(c)
    setBusy(false)
  }
  return (
    <Sheet title="本机已有数据">
      <p style={{ margin: 0, fontSize: 15, lineHeight: 1.7 }}>
        这台设备上有 {askMerge} 条登录前的记录。要把它们合并到这个账号里，还是丢掉，只用云端的数据？
      </p>
      <p className="hint">如果之前载入过示例数据、不想要了，选“丢掉”。</p>
      <button className="btn solid" disabled={busy} onClick={() => pick('merge')}>
        合并到账号
      </button>
      <button className="btn btn-danger" disabled={busy} onClick={() => pick('discard')}>
        丢掉本机数据
      </button>
    </Sheet>
  )
}

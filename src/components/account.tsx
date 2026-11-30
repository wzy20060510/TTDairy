import { useEffect, useRef, useState } from 'react'
import { isEnter } from '../lib/keys'
import { removeAvatar, saveProfile, uploadAvatar, USERNAME_RE, usernameAvailable, useProfile, type Profile } from '../lib/profile'
import { Avatar, AvatarCropper } from './Avatar'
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
    if (!isLink && !/^\d{6,10}$/.test(c)) return setErr('请填邮件里的那串数字')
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
            验证码已经发到 <b style={{ color: 'var(--ink)' }}>{mail}</b>，没收到的话看看垃圾邮件。
          </p>
          <Field label="验证码">
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="邮件里的数字"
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
      <button className="btn solid" disabled={busy} onClick={() => pick('merge')}>
        合并到账号
      </button>
      <button className="btn btn-danger" disabled={busy} onClick={() => pick('discard')}>
        丢掉本机数据
      </button>
    </Sheet>
  )
}

/** 编辑个人资料：昵称、用户名（全站唯一）、生日 */
export function ProfileSheet({ profile, email, onClose }: { profile: Profile | null; email: string; onClose: () => void }) {
  const [nickname, setNickname] = useState(profile?.nickname ?? '')
  const [username, setUsername] = useState(profile?.username ?? '')
  const [birthday, setBirthday] = useState(profile?.birthday ?? '')
  const [check, setCheck] = useState<'idle' | 'checking' | 'ok' | 'taken' | 'unknown'>('idle')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const name = username.trim().toLowerCase()
  const unchanged = name === (profile?.username ?? '')
  const formatOk = name === '' || USERNAME_RE.test(name)

  // 停止输入半秒后去云端查用户名有没有被占用
  useEffect(() => {
    if (!name || unchanged || !formatOk) {
      setCheck('idle')
      return
    }
    setCheck('checking')
    let alive = true
    const t = setTimeout(async () => {
      const ok = await usernameAvailable(name)
      if (alive) setCheck(ok === null ? 'unknown' : ok ? 'ok' : 'taken')
    }, 500)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [name, unchanged, formatOk])

  let usernameHint = '以后朋友可以搜这个加你。只能用小写字母、数字和下划线，3 到 20 位。'
  let usernameWarn = false
  if (!formatOk) {
    usernameHint = name.length < 3 ? '至少 3 位' : name.length > 20 ? '最多 20 位' : '只能用小写字母、数字和下划线'
    usernameWarn = true
  } else if (check === 'checking') usernameHint = '正在检查能不能用……'
  else if (check === 'ok') usernameHint = '可以用'
  else if (check === 'taken') {
    usernameHint = '已经被别人用了，换一个吧'
    usernameWarn = true
  } else if (check === 'unknown') usernameHint = '现在查不了是否被占用（可能没联网），保存时会再检查'

  const nickOk = nickname.trim().length <= 20
  const canSave = !busy && formatOk && nickOk && check !== 'taken' && check !== 'checking'

  const save = async () => {
    if (!canSave) return
    setBusy(true)
    setErr('')
    const e = await saveProfile({ nickname, username: name || null, birthday: birthday || null })
    setBusy(false)
    if (e) return setErr(e)
    onClose()
  }

  return (
    <Sheet title="个人资料" onClose={onClose} onSave={save} saveDisabled={!canSave}>
      <AvatarEditor fallbackName={nickname || name || email.split('@')[0]} />
      <Field label="昵称">
        <input
          placeholder={email.split('@')[0]}
          maxLength={20}
          value={nickname}
          autoFocus={!profile?.nickname}
          onChange={(e) => setNickname(e.target.value)}
          onKeyDown={(e) => isEnter(e) && save()}
        />
      </Field>
      <div className="field">
        <label className="flabel" htmlFor="ttd-username">
          用户名
        </label>
        <div className="at-input">
          <span aria-hidden="true">@</span>
          <input
            id="ttd-username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="比如 tingtong"
            maxLength={20}
            value={username}
            onChange={(e) => setUsername(e.target.value.replace(/\s/g, '').toLowerCase())}
            onKeyDown={(e) => isEnter(e) && save()}
            aria-describedby="ttd-username-hint"
          />
        </div>
        <span id="ttd-username-hint" className={'hint' + (usernameWarn ? ' warn' : '')} role="status">
          {usernameHint}
        </span>
      </div>
      <Field label="生日">
        <div className="inline">
          <input type="date" value={birthday} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setBirthday(e.target.value)} />
          {birthday && (
            <button type="button" className="btn ghost sm" onClick={() => setBirthday('')}>
              清除
            </button>
          )}
        </div>
      </Field>
      <Field label="邮箱">
        <input value={email} readOnly disabled />
      </Field>
      {err && <p className="hint warn">{err}</p>}
    </Sheet>
  )
}

/** 头像：选照片 → 裁剪 → 立即上传（不用等点“保存”） */
function AvatarEditor({ fallbackName }: { fallbackName: string }) {
  const { profile } = useProfile()
  const [file, setFile] = useState<File | null>(null)
  const [msg, setMsg] = useState('')
  const [warn, setWarn] = useState(false)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="av-edit">
      <Avatar p={{ avatar: profile?.avatar, nickname: fallbackName }} size={72} />
      <div className="av-edit-btns">
        <button type="button" className="btn ghost sm" disabled={busy} onClick={() => input.current?.click()}>
          {profile?.avatar ? '更换头像' : '设置头像'}
        </button>
        {profile?.avatar && (
          <button
            type="button"
            className="text-btn"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              const e = await removeAvatar()
              setBusy(false)
              setWarn(!!e)
              setMsg(e ?? '')
            }}
          >
            移除
          </button>
        )}
      </div>
      {msg && <p className={'hint' + (warn ? ' warn' : '')}>{msg}</p>}
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) setFile(f)
          e.target.value = ''
        }}
      />
      {file && (
        <AvatarCropper
          file={file}
          onCancel={() => setFile(null)}
          onDone={async (blob) => {
            const e = await uploadAvatar(blob)
            if (e) throw new Error(e)
            setFile(null)
            setWarn(false)
            setMsg('')
          }}
        />
      )}
    </div>
  )
}

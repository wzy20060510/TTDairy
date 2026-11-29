import { createClient, type EmailOtpType, type Session } from '@supabase/supabase-js'
import { useSyncExternalStore } from 'react'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_KEY as string | undefined

/** 没填 Supabase 地址时，整个应用照常以纯本地模式运行 */
export const cloudEnabled = !!(url && key)

export const supabase = cloudEnabled
  ? createClient(url!, key!, {
      // detectSessionInUrl：点邮件里的登录链接跳回网页时，自动从地址里取出登录状态
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'ttd-auth' },
    })
  : null

/* ---------- 登录状态 ---------- */

let snap: { session: Session | null; ready: boolean } = { session: null, ready: !cloudEnabled }
const subs = new Set<() => void>()
const emit = (session: Session | null) => {
  snap = { session, ready: true }
  subs.forEach((f) => f())
}

if (supabase) {
  supabase.auth.getSession().then(({ data }) => emit(data.session))
  supabase.auth.onAuthStateChange((_e, s) => emit(s))
}

export function useSession() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => snap,
  )
}

export const currentSession = () => snap.session

/* ---------- 邮箱验证码 ---------- */

/** 把 Supabase 的英文报错换成看得懂的中文 */
export function explain(e: unknown): string {
  const err = e as { message?: string; code?: string; status?: number; name?: string }
  const msg = err?.message ?? String(e)
  const code = err?.code ?? ''
  if (/failed to fetch|network|load failed|timeout/i.test(msg) || err?.name === 'AuthRetryableFetchError')
    return '连不上服务器，检查一下网络再试'
  if (code === 'over_email_send_rate_limit' || err?.status === 429 || /rate limit/i.test(msg))
    return '发送太频繁了，过一会儿再试（默认邮件服务每小时只能发几封）'
  if (code === 'email_address_not_authorized' || /not authorized/i.test(msg))
    return '这个邮箱收不到：Supabase 自带的邮件服务只发给项目成员，需要在 Supabase 里配置自己的邮件服务（SMTP）'
  if (code === 'otp_expired' || /expired|invalid/i.test(msg)) return '验证码不对，或者已经过期了'
  if (code === 'email_address_invalid' || /email.*invalid|invalid.*email/i.test(msg)) return '邮箱格式不对'
  return msg
}

export async function sendCode(email: string) {
  if (!supabase) return '还没有配置云端'
  const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } })
  return error ? explain(error) : null
}

export async function verifyCode(email: string, token: string) {
  if (!supabase) return '还没有配置云端'
  const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' })
  return error ? explain(error) : null
}

/**
 * 从邮件里的登录链接取出 token。
 * 邮箱可能把链接包一层跳转（参数被编码），所以多解码几次，并且只看 /verify 后面的部分。
 */
export function parseLoginLink(text: string): { tokenHash: string; type: EmailOtpType } | null {
  let s = text.trim()
  for (let i = 0; i < 4; i++) {
    const at = s.indexOf('/verify')
    if (at >= 0) {
      const tail = s.slice(at)
      const tok = tail.match(/[?&]token=([^&#\s"']+)/)
      if (tok) {
        const type = tail.match(/[?&]type=([a-z_]+)/)?.[1] ?? 'magiclink'
        return { tokenHash: decodeURIComponent(tok[1]), type: type as EmailOtpType }
      }
    }
    try {
      const d = decodeURIComponent(s)
      if (d === s) break
      s = d
    } catch {
      break
    }
  }
  return null
}

export async function verifyLink(text: string) {
  if (!supabase) return '还没有配置云端'
  const p = parseLoginLink(text)
  if (!p) return '没认出这个链接，请复制邮件里“Sign in”按钮的链接地址'
  const { error } = await supabase.auth.verifyOtp({ token_hash: p.tokenHash, type: p.type })
  return error ? explain(error) : null
}

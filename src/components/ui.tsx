import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** 手机上是底部弹层，宽屏上是居中对话框 */
export function Sheet({
  title,
  onClose,
  onSave,
  saveLabel = '保存',
  saveDisabled,
  children,
}: {
  title: string
  onClose?: () => void // 不传就不能关，必须在里面做选择
  onSave?: () => void
  saveLabel?: string
  saveDisabled?: boolean
  children: ReactNode
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', k)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', k)
      document.body.style.overflow = prev
    }
  }, [onClose])

  return createPortal(
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          {onClose ? (
            <button className="link" onClick={onClose}>
              取消
            </button>
          ) : (
            <span />
          )}
          <h2>{title}</h2>
          {onSave ? (
            <button className="link strong" disabled={saveDisabled} onClick={onSave}>
              {saveLabel}
            </button>
          ) : (
            <span />
          )}
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="field">
      <span className="flabel">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  )
}

export function Seg<T extends string>({
  options,
  value,
  onChange,
  size,
  full,
  label,
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
  size?: 'sm'
  full?: boolean
  label?: string
}) {
  return (
    <div className={'seg' + (size === 'sm' ? ' seg-sm' : '') + (full ? ' seg-full' : '')} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? 'on' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** 删除要点两次，防误触 */
export function ConfirmButton({ label, confirmLabel, onConfirm }: { label: string; confirmLabel: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 5000)
    return () => clearTimeout(t)
  }, [armed])
  return (
    <button type="button" className={'btn btn-danger' + (armed ? ' armed' : '')} onClick={() => (armed ? onConfirm() : setArmed(true))}>
      {armed ? confirmLabel : label}
    </button>
  )
}

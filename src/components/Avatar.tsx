import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { avatarUrl } from '../lib/profile'
import { Sheet } from './ui'

export interface Who {
  nickname?: string | null
  username?: string | null
  avatar?: string | null
}

export const nameOf = (p: Who | null | undefined, fallback = '某人') => p?.nickname || p?.username || fallback

/** 圆形头像；没设头像就显示名字的第一个字 */
export function Avatar({ p, size = 40, className = '' }: { p: Who | null | undefined; size?: number; className?: string }) {
  const url = avatarUrl(p?.avatar)
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [url])
  const first = Array.from(nameOf(p, '?'))[0]?.toUpperCase() ?? '?'
  return (
    <span className={'av ' + className} style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }} aria-hidden="true">
      {url && !broken ? <img src={url} alt="" loading="lazy" onError={() => setBroken(true)} /> : first}
    </span>
  )
}

/** 一排叠在一起的小头像 */
export function AvatarRow({ people, size = 24, max = 12 }: { people: (Who & { user_id: string })[]; size?: number; max?: number }) {
  const shown = people.slice(0, max)
  return (
    <span className="av-row">
      {shown.map((p) => (
        <span key={p.user_id} title={nameOf(p)}>
          <Avatar p={p} size={size} />
        </span>
      ))}
      {people.length > max && <span className="av-more">+{people.length - max}</span>}
    </span>
  )
}

const OUT = 320 // 输出 320×320

/** 选好照片后：拖动、缩放（滑杆 / 滚轮 / 双指），裁成圆形 */
export function AvatarCropper({ file, onCancel, onDone }: { file: File; onCancel: () => void; onDone: (b: Blob) => Promise<void> }) {
  const [src, setSrc] = useState<string>()
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [zoom, setZoom] = useState(1)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const stageRef = useRef<HTMLDivElement>(null)
  const [S, setS] = useState(280)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ d: number; z: number } | null>(null)

  useEffect(() => {
    let alive = true
    const u = URL.createObjectURL(file)
    setSrc(u)
    setErr('')
    const im = new Image()
    im.onload = () => alive && setImg(im)
    im.onerror = () => alive && setErr('这张图片打不开，换一张试试')
    im.src = u
    return () => {
      alive = false
      URL.revokeObjectURL(u)
    }
  }, [file])

  useEffect(() => {
    const el = stageRef.current
    if (el) setS(el.clientWidth)
  }, [img])

  const w = img?.naturalWidth ?? 1
  const h = img?.naturalHeight ?? 1
  const base = S / Math.min(w, h) // 刚好铺满圆框
  const scale = base * zoom
  const clamp = (p: { x: number; y: number }, z = zoom) => {
    const sc = base * z
    const mx = Math.max(0, (w * sc - S) / 2)
    const my = Math.max(0, (h * sc - S) / 2)
    return { x: Math.min(mx, Math.max(-mx, p.x)), y: Math.min(my, Math.max(-my, p.y)) }
  }
  const setZoomTo = (z: number) => {
    const nz = Math.min(4, Math.max(1, z))
    setZoom(nz)
    setPos((p) => clamp(p, nz))
  }

  const down = (e: RPointerEvent) => {
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), z: zoom }
    }
  }
  const move = (e: RPointerEvent) => {
    const prev = pointers.current.get(e.pointerId)
    if (!prev) return
    const cur = { x: e.clientX, y: e.clientY }
    pointers.current.set(e.pointerId, cur)
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()]
      setZoomTo((pinch.current.z * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.current.d)
    } else if (pointers.current.size === 1) {
      setPos((p) => clamp({ x: p.x + cur.x - prev.x, y: p.y + cur.y - prev.y }))
    }
  }
  const up = (e: RPointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) pinch.current = null
  }

  const done = async () => {
    if (!img) return
    const c = document.createElement('canvas')
    c.width = OUT
    c.height = OUT
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, OUT, OUT)
    const side = S / scale
    const sx = w / 2 - pos.x / scale - side / 2
    const sy = h / 2 - pos.y / scale - side / 2
    ctx.drawImage(img, sx, sy, side, side, 0, 0, OUT, OUT)
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.88))
    if (!blob) return setErr('处理图片失败，换一张试试')
    setBusy(true)
    setErr('')
    try {
      await onDone(blob)
    } catch (x) {
      setErr((x as Error).message)
    }
    setBusy(false)
  }

  return (
    <Sheet title="裁剪头像" onClose={busy ? undefined : onCancel} onSave={done} saveLabel={busy ? '上传中…' : '使用'} saveDisabled={!img || busy}>
      <div
        ref={stageRef}
        className="crop-stage"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onWheel={(e) => setZoomTo(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))}
      >
        {src && img && (
          <img
            src={src}
            alt=""
            draggable={false}
            style={{
              width: w * scale,
              height: h * scale,
              transform: `translate(calc(-50% + ${pos.x}px), calc(-50% + ${pos.y}px))`,
            }}
          />
        )}
        <span className="crop-ring" aria-hidden="true" />
      </div>
      <label className="crop-zoom">
        <span className="sr-only">缩放</span>
        <span aria-hidden="true">−</span>
        <input type="range" min={1} max={4} step={0.01} value={zoom} onChange={(e) => setZoomTo(Number(e.target.value))} />
        <span aria-hidden="true">+</span>
      </label>
      <p className="hint" style={{ textAlign: 'center' }}>
        拖动照片调整位置
      </p>
      {err && <p className="hint warn">{err}</p>}
    </Sheet>
  )
}

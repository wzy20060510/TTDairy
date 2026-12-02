import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { IClose, IImage, ILeft, IPlus, ISearch } from '../components/Icons'
import { newNote } from '../components/sheets'
import { NotesDB, db, useNotes, type Note } from '../db'
import { deleteImages, getImageBlob, saveImage, useImageUrl } from '../lib/images'
import { useSession } from '../lib/supabase'
import { ComposeSheet } from './Friends'
import { hm, md, useMedia, weekdayName } from '../lib/date'
import { isEnter } from '../lib/keys'
import { go } from '../lib/nav'
import { NotesTitle } from '../components/NotesTitle'
import Mutters from './Mutters'

const isBlank = (n: Pick<Note, 'title' | 'body' | 'images'>) => !n.title.trim() && !n.body.trim() && n.images.length === 0

export default function Notes({ id }: { id?: string }) {
  if (id === 'mutters') return <Mutters />
  return <NotesPage id={id} />
}

function NotesPage({ id }: { id?: string }) {
  const wide = useMedia('(min-width: 900px)')
  const notes = useNotes()
  const [q, setQ] = useState('')
  const [tag, setTag] = useState<string | null>(null)

  const sorted = useMemo(() => (notes ?? []).slice().sort((a, b) => b.date - a.date), [notes])
  const tagCounts = useMemo(() => {
    const m = new Map<string, number>()
    sorted.forEach((n) => n.tags.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1)))
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [sorted])
  const allTags = tagCounts.map((t) => t[0])

  const kw = q.trim().toLowerCase()
  const list = sorted.filter(
    (n) =>
      (n.id === id || !isBlank(n)) &&
      (!tag || n.tags.includes(tag)) &&
      (!kw || (n.title + '\n' + n.body).toLowerCase().includes(kw)),
  )

  // 按月份分组
  const groups: [string, Note[]][] = []
  for (const n of list) {
    const d = new Date(n.date)
    const key = `${d.getFullYear()}年${d.getMonth() + 1}月`
    const g = groups[groups.length - 1]
    if (g && g[0] === key) g[1].push(n)
    else groups.push([key, [n]])
  }

  if (!wide && id) {
    return (
      <div className="page">
        <NoteEditor key={id} id={id} allTags={allTags} showBack />
      </div>
    )
  }

  const listEl = (
    <div className="page tight notes-list">
      <header className="page-head" style={{ alignItems: 'center' }}>
        <NotesTitle active="notes" />
        <button className="fab" aria-label="写一篇感想" onClick={() => newNote()}>
          <IPlus size={20} sw={2} />
        </button>
      </header>
      <label className="search">
        <ISearch size={18} />
        <input placeholder="搜索标题和正文" aria-label="搜索感想" value={q} onChange={(e) => setQ(e.target.value)} />
        {q && (
          <button className="icon-btn" style={{ width: 32, height: 32 }} aria-label="清空搜索" onClick={() => setQ('')}>
            <IClose size={16} />
          </button>
        )}
      </label>
      {tagCounts.length > 0 && (
        <div className="tags" role="group" aria-label="按标签筛选">
          <button className={'tag' + (tag == null ? ' on' : '')} aria-pressed={tag == null} onClick={() => setTag(null)}>
            全部
          </button>
          {tagCounts.map(([t, c]) => (
            <button key={t} className={'tag' + (tag === t ? ' on' : '')} aria-pressed={tag === t} onClick={() => setTag(tag === t ? null : t)}>
              #{t} {c}
            </button>
          ))}
        </div>
      )}
      <div>
        {notes && list.length === 0 && (
          <div className="empty">{sorted.some((n) => !isBlank(n)) ? '没有符合条件的感想。' : '还没有写过感想，点右上角的 ＋ 写第一篇。'}</div>
        )}
        {groups.map(([month, ns]) => (
          <div key={month}>
            <h2 className="day-label">{month}</h2>
            {ns.map((n) => (
              <NoteCard key={n.id} note={n} active={wide && n.id === id} />
            ))}
          </div>
        ))}
      </div>
    </div>
  )

  if (!wide) return listEl
  return (
    <div className="notes-wide">
      {listEl}
      <div className="notes-pane">
        {id ? <NoteEditor key={id} id={id} allTags={allTags} /> : <div className="pane-empty">选一篇感想，或者点 ＋ 写一篇新的</div>}
      </div>
    </div>
  )
}

function NoteCard({ note, active }: { note: Note; active: boolean }) {
  const d = new Date(note.date)
  const lines = note.body.trim().split('\n').filter(Boolean)
  const title = note.title.trim() || lines[0] || '（只有图片）'
  const excerpt = note.title.trim() ? lines.join(' ') : lines.slice(1).join(' ')
  return (
    <a href={'#/notes/' + note.id} className={'note-card' + (active ? ' active' : '')} aria-current={active ? 'true' : undefined}>
      <span className="note-main">
        <span className="note-date">
          {md(d)} {weekdayName(d)} {hm(d)}
        </span>
        <span className="note-title">{title}</span>
        {excerpt && <span className="note-ex">{excerpt}</span>}
        {note.tags.length > 0 && <span className="note-tags">{note.tags.map((t) => '#' + t).join('  ')}</span>}
      </span>
      {note.images[0] && <Thumb id={note.images[0]} />}
    </a>
  )
}

function Thumb({ id }: { id: string }) {
  const url = useImageUrl(id)
  return url ? <img className="note-thumb" src={url} alt="" /> : <span className="note-thumb" />
}

const pick = (n: Note) => ({ title: n.title, body: n.body, tags: n.tags, images: n.images })

function NoteEditor({ id, allTags, showBack }: { id: string; allTags: string[]; showBack?: boolean }) {
  const note = useLiveQuery(() => db.notes.get(id).then((n) => n ?? null), [id])
  const [d, setD] = useState<Note | null>(null)
  const [viewing, setViewing] = useState<string | null>(null)
  const [armed, setArmed] = useState(false)
  const [share, setShare] = useState<{ text: string; images: Blob[] } | null>(null)
  const [shared, setShared] = useState(false)
  const { session } = useSession()
  const loaded = useRef(false)
  const removed = useRef(false)
  const dRef = useRef(d)
  dRef.current = d
  const bodyRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (note && !loaded.current) {
      loaded.current = true
      setD(note)
    }
  }, [note])

  // 停止输入 0.4 秒后自动保存
  useEffect(() => {
    if (!d) return
    const t = setTimeout(() => NotesDB.update(id, pick(d)), 400)
    return () => clearTimeout(t)
  }, [d, id])

  // 离开时：空白的草稿直接丢掉，否则立即保存
  useEffect(
    () => () => {
      const x = dRef.current
      if (!x || removed.current) return
      if (isBlank(x)) NotesDB.remove(id)
      else NotesDB.update(id, pick(x))
    },
    [id],
  )

  useLayoutEffect(() => {
    const el = bodyRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = el.scrollHeight + 'px'
  }, [d?.body])

  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 5000)
    return () => clearTimeout(t)
  }, [armed])

  if (note === null || note?.deleted) {
    return (
      <div className="editor">
        {showBack && (
          <button className="back" onClick={() => go('#/notes')}>
            <ILeft size={20} />
            感想
          </button>
        )}
        <div className="empty">这篇感想不存在，或者已经删除了。</div>
      </div>
    )
  }
  if (!d) return null

  const set = (p: Partial<Note>) => setD((x) => (x ? { ...x, ...p } : x))
  const when = new Date(d.date)

  const addImages = async (files: FileList | null) => {
    if (!files?.length) return
    const ids: string[] = []
    for (const f of Array.from(files)) ids.push(await saveImage(f))
    setD((x) => (x ? { ...x, images: [...x.images, ...ids] } : x))
  }
  const removeImage = (img: string) => {
    setD((x) => (x ? { ...x, images: x.images.filter((i) => i !== img) } : x))
    deleteImages([img])
  }

  return (
    <div className="editor">
      <div className="editor-bar">
        {showBack ? (
          <button className="back" onClick={() => go('#/notes')}>
            <ILeft size={20} />
            感想
          </button>
        ) : (
          <span className="when">
            {md(when)} {weekdayName(when)} {hm(when)}
          </span>
        )}
        <span className="grow" />
        {session && !isBlank(d) && (
          <button
            className="btn sm ghost"
            onClick={async () => {
              const blobs = (await Promise.all(d.images.map((i) => getImageBlob(i)))).filter((b): b is Blob => !!b)
              const text = [d.title.trim(), d.body.trim()].filter(Boolean).join('\n')
              setShared(false)
              setShare({ text, images: blobs })
            }}
          >
            {shared ? '已发到时刻' : '发到时刻'}
          </button>
        )}
        <button
          className={'btn sm ' + (armed ? 'btn-danger armed' : 'ghost')}
          onClick={async () => {
            if (!armed) return setArmed(true)
            removed.current = true
            await NotesDB.remove(id)
            await deleteImages(d.images)
            go('#/notes')
          }}
        >
          {armed ? '再点一次删除' : '删除'}
        </button>
      </div>
      {showBack && (
        <span className="when hint">
          {md(when)} {weekdayName(when)} {hm(when)}
        </span>
      )}
      <input
        className="editor-title"
        placeholder="标题"
        aria-label="标题"
        value={d.title}
        autoFocus={isBlank(d)}
        onChange={(e) => set({ title: e.target.value })}
        onKeyDown={(e) => {
          if (isEnter(e)) {
            e.preventDefault()
            bodyRef.current?.focus()
          }
        }}
      />
      <TagEditor tags={d.tags} all={allTags} onChange={(tags) => set({ tags })} />
      <textarea
        ref={bodyRef}
        className="editor-body"
        placeholder="写点什么……"
        aria-label="正文"
        value={d.body}
        onChange={(e) => set({ body: e.target.value })}
      />
      <div className="img-grid">
        {d.images.map((img) => (
          <NoteImage key={img} id={img} onOpen={() => setViewing(img)} onRemove={() => removeImage(img)} />
        ))}
        <label className="img-add">
          <input
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            onChange={(e) => {
              addImages(e.target.files)
              e.target.value = ''
            }}
          />
          <IImage size={22} />
          添加图片
        </label>
      </div>
      <p className="hint">自动保存。空白的草稿离开后会自动丢弃。</p>
      {viewing && <Lightbox id={viewing} onClose={() => setViewing(null)} />}
      {share && (
        <ComposeSheet
          fromNote
          initialText={share.text}
          initialImages={share.images}
          onClose={() => setShare(null)}
          onDone={() => setShared(true)}
        />
      )}
    </div>
  )
}

function NoteImage({ id, onOpen, onRemove }: { id: string; onOpen: () => void; onRemove: () => void }) {
  const url = useImageUrl(id)
  return (
    <div className="img-cell">
      <button onClick={onOpen} aria-label="查看大图">
        {url && <img src={url} alt="" />}
      </button>
      <button className="img-del" aria-label="移除这张图片" onClick={onRemove}>
        <IClose size={16} sw={2.2} />
      </button>
    </div>
  )
}

function Lightbox({ id, onClose }: { id: string; onClose: () => void }) {
  const url = useImageUrl(id)
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label="图片" onClick={onClose}>
      {url && <img src={url} alt="" />}
      <button className="icon-btn" aria-label="关闭" onClick={onClose}>
        <IClose size={22} />
      </button>
    </div>
  )
}

function TagEditor({ tags, all, onChange }: { tags: string[]; all: string[]; onChange: (t: string[]) => void }) {
  const [v, setV] = useState('')
  const add = () => {
    const t = v.trim().replace(/^[#＃]+/, '').trim()
    if (t && !tags.includes(t)) onChange([...tags, t])
    setV('')
  }
  return (
    <div className="tag-edit">
      {tags.map((t) => (
        <span key={t} className="tag-chip">
          #{t}
          <button aria-label={'移除标签 ' + t} onClick={() => onChange(tags.filter((x) => x !== t))}>
            <IClose size={14} />
          </button>
        </span>
      ))}
      <input
        className="tag-input"
        list="ttd-tags"
        placeholder="+ 标签"
        aria-label="添加标签，回车确认"
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (isEnter(e) || ((e.key === ',' || e.key === '，') && !e.nativeEvent.isComposing)) {
            e.preventDefault()
            add()
          } else if (e.key === 'Backspace' && !v && tags.length) onChange(tags.slice(0, -1))
        }}
        onBlur={add}
      />
      <datalist id="ttd-tags">
        {all
          .filter((t) => !tags.includes(t))
          .map((t) => (
            <option key={t} value={t} />
          ))}
      </datalist>
    </div>
  )
}

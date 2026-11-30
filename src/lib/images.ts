import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { db, notifyChange, uid } from '../db'
import { currentSession, supabase } from './supabase'

export const BUCKET = 'images'
const path = (userId: string, id: string) => `${userId}/${id}`

export async function compress(file: Blob): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file)
    const max = 1600
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
    const w = Math.round(bmp.width * k)
    const h = Math.round(bmp.height * k)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h)
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.85))
    return blob ?? file
  } catch {
    return file // 解不开的格式就原样存
  }
}

export async function saveImage(file: File) {
  const id = uid()
  await db.images.add({ id, blob: await compress(file), createdAt: Date.now(), uploaded: 0 })
  notifyChange()
  return id
}

/** 删本地，登录了再顺手删云端（失败也不影响） */
export async function deleteImages(ids: string[]) {
  if (!ids.length) return
  await db.images.bulkDelete(ids)
  const s = currentSession()
  if (supabase && s) {
    supabase.storage
      .from(BUCKET)
      .remove(ids.map((i) => path(s.user.id, i)))
      .catch(() => {})
  }
}

/** 本机没有这张图（别的设备上传的），从云端下载 */
const fetching = new Set<string>()
async function fetchRemote(id: string) {
  const s = currentSession()
  if (!supabase || !s || fetching.has(id)) return
  fetching.add(id)
  try {
    const { data } = await supabase.storage.from(BUCKET).download(path(s.user.id, id))
    if (data) await db.images.put({ id, blob: data, createdAt: Date.now(), uploaded: 1 })
  } finally {
    setTimeout(() => fetching.delete(id), 30000) // 失败的过一会儿可以再试
  }
}

/** 取一张感想图片的原图（本机没有就从云端下载），转发到时刻时用 */
export async function getImageBlob(id: string): Promise<Blob | null> {
  const rec = await db.images.get(id)
  if (rec) return rec.blob
  const s = currentSession()
  if (!supabase || !s) return null
  const { data } = await supabase.storage.from(BUCKET).download(path(s.user.id, id))
  return data ?? null
}

export function useImageUrl(id: string) {
  const rec = useLiveQuery(() => db.images.get(id).then((r) => r ?? null), [id])
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (rec === null) {
      fetchRemote(id)
      return
    }
    if (!rec) return
    const u = URL.createObjectURL(rec.blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [rec, id])
  return url
}

/** 上传还没上传的图片 */
export async function uploadPendingImages(userId: string) {
  if (!supabase) return
  const list = await db.images.where('uploaded').equals(0).toArray()
  for (const img of list) {
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(path(userId, img.id), img.blob, { upsert: true, contentType: img.blob.type || 'image/jpeg' })
    if (error) throw error
    await db.images.update(img.id, { uploaded: 1 })
  }
}

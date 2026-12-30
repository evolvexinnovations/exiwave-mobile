import { useEffect, useState } from 'react'
import { Buffer } from 'buffer'
import { http } from '../../core/http/client'
import { inImageQueue, usableImage, usePhotoRetry } from '../../core/http/imageLoad'

/**
 * Profile photos that follow a change (rows 47–49, 23 Nov). The photo URL used to be the same for every
 * version (`/users/{id}/avatar`) and the server allowed caching it for an hour, so Android's HTTP cache
 * kept answering with the OLD photo even after the app knew a new one existed. The version
 * (`avatarUpdatedAt`) is now part of the request (`?v=`), so a new photo is always a new download, and
 * an unchanged one is reused from memory across every row that shows it.
 */
const cache = new Map<string, string>()
const MAX = 300

function remember(key: string, uri: string) {
  if (cache.size >= MAX) { const first = cache.keys().next().value; if (first) cache.delete(first) }
  cache.set(key, uri)
}

export async function fetchAvatarVersion(userId: string, version: string): Promise<string> {
  const res = await inImageQueue(() => http.get<ArrayBuffer>(`/users/${userId}/avatar`, { params: { v: version }, responseType: 'arraybuffer', headers: { 'Cache-Control': 'no-cache' } }))
  // 5 Dec: an empty answer (a "not modified" passed through, a cut-off download) is not a photo.
  if (!usableImage(res.data)) throw new Error('empty photo')
  const mime = (res.headers?.['content-type'] as string) || 'image/jpeg'
  return `data:${mime};base64,${Buffer.from(res.data).toString('base64')}`
}

export function useFreshAvatarUri(userId: string | null | undefined, avatarUpdatedAt: string | null | undefined): string | null {
  const key = userId && avatarUpdatedAt ? `${userId}:${avatarUpdatedAt}` : null
  const [loaded, setLoaded] = useState<{ key: string; uri: string } | null>(null)
  const retry = usePhotoRetry()

  useEffect(() => {
    if (!key || !userId || !avatarUpdatedAt || cache.has(key)) return
    let alive = true
    fetchAvatarVersion(userId, avatarUpdatedAt)
      .then((u) => { remember(key, u); if (alive) { setLoaded({ key, uri: u }); retry.ok() } })
      .catch(() => { if (alive) retry.fail() /* initials meanwhile; tried again later */ })
    return () => { alive = false }
  }, [key, userId, avatarUpdatedAt, retry.attempt]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!key) return null
  return cache.get(key) ?? (loaded?.key === key ? loaded.uri : null)
}

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Buffer } from 'buffer'
import { inImageQueue, usableImage, usePhotoRetry } from '../core/http/imageLoad'
import { usersApi } from '../modules/users'
import { groupsApi } from '../modules/groups'

// Downloaded avatars as data URIs, keyed by userId + the cache-busting timestamp, so a new photo
// refetches but an unchanged one is reused across every row that shows it.
const cache = new Map<string, string>()

export function useAvatarUri(userId: string | null | undefined, avatarUpdatedAt: string | null | undefined): string | null {
  const key = userId && avatarUpdatedAt ? `${userId}:${avatarUpdatedAt}` : null
  const [uri, setUri] = useState<string | null>(key ? cache.get(key) ?? null : null)
  const retry = usePhotoRetry()

  useEffect(() => {
    if (!key || !userId || cache.has(key)) return
    let alive = true
    inImageQueue(() => usersApi.avatarImage(userId))
      .then(({ data, mime }) => {
        if (!usableImage(data)) throw new Error('empty photo')
        const u = `data:${mime};base64,${Buffer.from(data).toString('base64')}`
        cache.set(key, u)
        if (alive) { setUri(u); retry.ok() }
      })
      .catch(() => { if (alive) retry.fail() /* initials meanwhile */ })
    return () => { alive = false }
  }, [key, userId, retry.attempt]) // eslint-disable-line react-hooks/exhaustive-deps

  return key ? (uri ?? cache.get(key) ?? null) : null
}

/** The cache-busting timestamp for a peer, read from the (already-cached) public-profile query. */
export function useAvatarMeta(userId: string | null | undefined): string | null {
  const q = useQuery({ queryKey: ['profile', userId], queryFn: () => usersApi.profile(userId!), enabled: !!userId })
  return q.data?.avatarUpdatedAt ?? null
}

// ---- group avatars (same mechanism, separate endpoints + cache namespace) ----

export function useGroupAvatarUri(groupId: string | null | undefined, avatarUpdatedAt: string | null | undefined): string | null {
  const key = groupId && avatarUpdatedAt ? `g:${groupId}:${avatarUpdatedAt}` : null
  const [uri, setUri] = useState<string | null>(key ? cache.get(key) ?? null : null)
  const retry = usePhotoRetry()

  useEffect(() => {
    if (!key || !groupId || cache.has(key)) return
    let alive = true
    inImageQueue(() => groupsApi.avatarImage(groupId))
      .then(({ data, mime }) => {
        if (!usableImage(data)) throw new Error('empty photo')
        const u = `data:${mime};base64,${Buffer.from(data).toString('base64')}`
        cache.set(key, u)
        if (alive) { setUri(u); retry.ok() }
      })
      .catch(() => { if (alive) retry.fail() /* group icon meanwhile */ })
    return () => { alive = false }
  }, [key, groupId, retry.attempt]) // eslint-disable-line react-hooks/exhaustive-deps

  return key ? (uri ?? cache.get(key) ?? null) : null
}

/** The cache-busting timestamp for a group, read from the (already-cached) group query. */
export function useGroupAvatarMeta(groupId: string | null | undefined): string | null {
  const q = useQuery({ queryKey: ['group', groupId], queryFn: () => groupsApi.get(groupId!), enabled: !!groupId })
  return q.data?.avatarUpdatedAt ?? null
}

// ---- any signed-in image by a key + version (community photo/cover, community group icons — TC-247) ----

/** `load` runs once per (key, version); the image is kept as a data URI in the shared cache. */
export function useAuthedImage(key: string | null, version: string | null | undefined, load: () => Promise<{ data: ArrayBuffer; mime: string }>): string | null {
  const k = key && version ? `i:${key}:${version}` : null
  const [uri, setUri] = useState<string | null>(k ? cache.get(k) ?? null : null)
  const retry = usePhotoRetry()
  useEffect(() => {
    if (!k || cache.has(k)) return
    let alive = true
    inImageQueue(load).then(({ data, mime }) => {
      if (!usableImage(data)) throw new Error('empty image')
      const u = `data:${mime};base64,${Buffer.from(data).toString('base64')}`
      cache.set(k, u)
      if (alive) { setUri(u); retry.ok() }
    }).catch(() => { if (alive) retry.fail() /* placeholder meanwhile */ })
    return () => { alive = false }
  }, [k, retry.attempt]) // eslint-disable-line react-hooks/exhaustive-deps
  return k ? (uri ?? cache.get(k) ?? null) : null
}

/** Put a just-uploaded image in the cache so it shows at once (no download of what we just sent). */
export function primeAuthedImage(key: string, version: string, dataUri: string): void { cache.set(`i:${key}:${version}`, dataUri) }

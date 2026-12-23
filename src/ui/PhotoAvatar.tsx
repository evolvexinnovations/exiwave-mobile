import { useEffect } from 'react'
import { Image } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Avatar } from './components'
import { useTheme } from './theme'
import { LinearGradient } from 'expo-linear-gradient'
import { useAvatarMeta, useGroupAvatarUri, useGroupAvatarMeta } from '../hooks/useAvatar'
import { useFreshAvatarUri } from '../features/contacts/avatarFresh'
import { ensureProfileSync } from '../features/contacts/profileSync'

/**
 * Avatar that shows the user's uploaded photo when `avatarUpdatedAt` is known, else initials. The photo is
 * fetched per version (a changed photo is a new download — rows 47–49), and the first avatar on screen
 * starts listening for "profile updated" so other people's new photos show at once.
 */
export function PhotoAvatar({ name, id, size = 48, avatarUpdatedAt, online }:
  { name: string; id: string; size?: number; avatarUpdatedAt?: string | null; online?: boolean }) {
  useEffect(() => { ensureProfileSync() }, [])
  const uri = useFreshAvatarUri(id || null, avatarUpdatedAt)
  return <Avatar name={name} id={id} size={size} uri={uri ?? undefined} online={online} />
}

/** Placeholder ids used by screens that have no user yet (e.g. call screens before the peer is known). */
const NO_USER = new Set(['', 'x'])

/** Avatar for another user whose photo timestamp we read from the cached public profile. */
export function PeerAvatar({ name, id, size = 48, online }:
  { name: string; id: string; size?: number; online?: boolean }) {
  const updatedAt = useAvatarMeta(NO_USER.has(id) ? null : id)
  return <PhotoAvatar name={name} id={id} size={size} avatarUpdatedAt={NO_USER.has(id) ? null : updatedAt} online={online} />
}

/**
 * A group's photo (DP). Shows the uploaded group image when set, otherwise the group icon.
 * Pass `avatarUpdatedAt` when the caller already has the group loaded; otherwise it self-fetches.
 */
export function GroupAvatar({ groupId, size = 48, avatarUpdatedAt }:
  { groupId: string; size?: number; avatarUpdatedAt?: string | null }) {
  const t = useTheme()
  const selfMeta = useGroupAvatarMeta(avatarUpdatedAt === undefined ? groupId : null)
  const meta = avatarUpdatedAt === undefined ? selfMeta : avatarUpdatedAt
  const uri = useGroupAvatarUri(groupId, meta)
  if (uri) return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.colors.surfaceAlt }} />
  return (
    <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="people" size={size * 0.46} color="#fff" />
    </LinearGradient>
  )
}

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { notificationsApi } from '../../modules/notifications'
import type { NotificationPreference } from '../../modules/types'
import { useSpacePrefs } from './spacePrefs'

export type NotifKey = 'groups' | 'circles' | 'circleMessages' | 'circleMentions' | 'circleAnnouncements' | 'circleInvites' | 'channels' | 'channelPreview'

/**
 * 23 Dec: the account's notification switches (server) for the Groups / Circle / Channels pages. A switch flips at
 * once and goes back if the save fails. Same cache as Settings → Notifications (['notifPrefs']).
 */
export function useNotifPrefs() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['notifPrefs'], queryFn: notificationsApi.preferences })
  const [error, setError] = useState(false)
  const value = (k: NotifKey) => (q.data?.[k] as boolean | undefined) ?? true
  async function set(k: NotifKey, v: boolean) {
    setError(false)
    const before = q.data
    qc.setQueryData(['notifPrefs'], (old: NotificationPreference | undefined) => ({ ...(old ?? {}), [k]: v }) as NotificationPreference)
    try {
      const next = await notificationsApi.update({ [k]: v })
      qc.setQueryData(['notifPrefs'], next)
      useSpacePrefs.setState({ savedAt: Date.now() })
    } catch {
      qc.setQueryData(['notifPrefs'], before)
      setError(true)
    }
  }
  return { loading: q.isLoading, value, set, error }
}

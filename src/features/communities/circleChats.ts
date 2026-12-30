import { useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { circlesApi } from '../../modules/circles'
import { circleChatIds } from './circleChatsModel'
import { useSpacePrefs } from '../spaces/spacePrefs'

const EMPTY = new Set<string>()

/** Ids of my circles' own chats (announcement groups), so Chats / Groups / the unread badge can leave them out. */
export function useCircleChatIds(): Set<string> {
  const q = useQuery({
    // Under ['circles'] so creating / joining / leaving a circle (which invalidates ['circles']) refreshes it.
    queryKey: ['circles', 'chat-ids'],
    queryFn: async () => [...circleChatIds((await circlesApi.mine('ACTIVE', 0, 100)).items)],
    staleTime: 60_000
  })
  // 23 Dec: Circle settings (notification sound, auto-download, storage) need to know which chats are a circle's.
  useEffect(() => { if (q.data) useSpacePrefs.getState().setCircleChatIds(q.data) }, [q.data])
  return useMemo(() => (q.data ? new Set(q.data) : EMPTY), [q.data])
}

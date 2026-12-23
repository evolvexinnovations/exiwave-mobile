import { useMemo } from 'react'
import { useQuery, useQueries } from '@tanstack/react-query'
import { groupsApi } from '../../modules/groups'
import { usersApi } from '../../modules/users'
import { useContacts } from '../../hooks/useMe'
import { useAuthStore } from '../../core/auth/authStore'
import { usePhonebook } from '../contacts/phonebook'
import { useRListT } from '../../core/i18n/extra/r1116List'
import { groupMemberLine, type MemberName } from './listModel'

/** How many members without a saved name get their number looked up (the line is one row anyway). */
const NUMBERS_FOR = 12

/**
 * "Ravi, Neetha, +91 98480 12345, ~Kiran, You" for a group (WhatsApp's group subtitle): names you saved
 * (ExiWave alias or phone contacts) first, then the others' numbers, or their own profile name while
 * the number isn't known. '' until the member list has loaded. Same members query as the chat screen.
 */
export function useGroupMemberLine(groupId: string | null | undefined): string {
  const myId = useAuthStore((s) => s.userId)
  const rl = useRListT()
  const { byId } = useContacts()
  const pb = usePhonebook((s) => s.names)
  const members = useQuery({ queryKey: ['group', groupId, 'members'], queryFn: () => groupsApi.members(groupId!), enabled: !!groupId, staleTime: 5 * 60_000 })
  const unsaved = useMemo(() => (members.data ?? []).filter((m) => m.userId !== myId && !byId.get(m.userId)?.alias && !pb[m.userId]).slice(0, NUMBERS_FOR).map((m) => m.userId),
    [members.data, myId, byId, pb])
  const profiles = useQueries({
    queries: unsaved.map((id) => ({ queryKey: ['profile', id], queryFn: () => usersApi.profile(id), staleTime: 10 * 60_000, retry: 1 }))
  })
  const phoneOf = new Map<string, string | null>()
  unsaved.forEach((id, i) => phoneOf.set(id, profiles[i]?.data?.phoneNumber ?? null))
  if (!groupId || !members.data) return ''
  const list: MemberName[] = members.data.map((m) => ({
    userId: m.userId,
    saved: byId.get(m.userId)?.alias || pb[m.userId] || null,
    phone: phoneOf.get(m.userId) ?? null,
    profileName: m.displayName
  }))
  return groupMemberLine(list, myId, rl('rlist.you'))
}

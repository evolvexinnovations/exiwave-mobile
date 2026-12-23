import { phonebookName, usePhonebook } from '../features/contacts/phonebook'
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { usersApi } from '../modules/users'
import { contactsApi } from '../modules/contacts'
import { useAuthStore } from '../core/auth/authStore'
import type { ContactView } from '../modules/types'

/** Reserved id of the official "ExiWave" account (see OfficialAccount.java / V93__official_announcements.sql)
 * that posts feature announcements to everyone - it's nobody's contact, so nameOf() special-cases it below. */
import { OFFICIAL_ACCOUNT_ID } from '../features/official/officialAccount'
export { OFFICIAL_ACCOUNT_ID }

export function useMe() {
  const status = useAuthStore((s) => s.status)
  return useQuery({ queryKey: ['me'], queryFn: usersApi.me, enabled: status === 'signedIn', staleTime: 5 * 60_000 })
}

/** The user's contacts, with a name lookup helper used across chats, calls and status. */
export function useContacts() {
  const status = useAuthStore((s) => s.status)
  const q = useQuery({
    queryKey: ['contacts'],
    queryFn: async () => (await contactsApi.list(0, 500)).items,
    enabled: status === 'signedIn',
    staleTime: 5 * 60_000
  })
  // Decorate with the phone's address-book name when no ExiWave alias was set, so every list that
  // renders `alias || displayName` shows the saved name (WhatsApp-style) without changes.
  const pb = usePhonebook((s) => s.names)
  // Memoised: a fresh array/Map on every render made every consumer's effects/memos re-run each time
  // (render storms → jank, and in long sessions memory growth).
  const { decorated, byId } = useMemo(() => {
    const decorated = (q.data ?? []).map((c) => (c.alias || !pb[c.userId] ? c : { ...c, alias: pb[c.userId] }))
    return { decorated, byId: new Map<string, ContactView>(decorated.map((c) => [c.userId, c])) }
  }, [q.data, pb])
  const nameOf = (id?: string | null) => {
    if (!id) return 'Unknown'
    if (id === OFFICIAL_ACCOUNT_ID) return 'ExiWave'
    const c = byId.get(id)
    return c?.alias || phonebookName(id) || c?.displayName || 'Unknown'
  }
  return { ...q, contacts: decorated, byId, nameOf }
}

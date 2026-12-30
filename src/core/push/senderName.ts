import { queryClient } from '../query'
import { usersApi } from '../../modules/users'
import type { ContactView, PublicProfile } from '../../modules/types'
import { hydratePhonebook, phonebookName, rememberPhonebookName } from '../../features/contacts/phonebook'
import { addressBookNameFor } from '../../features/calls/callerIdentity'
import { pickSenderName } from './senderNameModel'
import { ensureOwnCountry } from '../../features/contacts/ownCountry'

/**
 * The title for a message notification from `userId`: your saved name for them (ExiWave alias, or the
 * name in your phone's contacts), else their number. Works in the background too: the phone-book
 * names are loaded from disk if this app run hasn't loaded them yet, and a number not matched yet is
 * looked up in the address book directly (on the phone only; nothing is sent anywhere).
 */
export async function notificationSenderName(userId: string, fallback = 'ExiWave user'): Promise<string> {
  const contacts = queryClient.getQueryData<ContactView[]>(['contacts'])
  const alias = contacts?.find((c) => c.userId === userId)?.alias
  if (alias?.trim()) return alias.trim()
  await hydratePhonebook().catch(() => {})
  // App closed (background task): the own country isn't known yet, so "98480…" saved without +91 would
  // be read as another country's number and the saved name never found.
  await ensureOwnCountry().catch(() => {})
  const pb = phonebookName(userId)
  if (pb?.trim()) return pb.trim()
  let phone: string | null = null
  let profile: string | null = contacts?.find((c) => c.userId === userId)?.displayName ?? null
  try {
    const p = await queryClient.fetchQuery({ queryKey: ['profile', userId], queryFn: () => usersApi.profile(userId), staleTime: 10 * 60_000 })
    phone = (p as PublicProfile).phoneNumber ?? null
    profile = profile || (p as PublicProfile).displayName || null
  } catch { /* offline: fall through */ }
  let ab: string | null = null
  if (phone) {
    ab = await addressBookNameFor(phone).catch(() => null)
    if (ab) rememberPhonebookName(userId, ab)
  }
  return pickSenderName({ alias, phonebook: pb, addressBook: ab, phone, profile }, fallback)
}

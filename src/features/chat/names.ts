import { useQuery } from '@tanstack/react-query'
import { usersApi } from '../../modules/users'
import { useContacts, useMe, OFFICIAL_ACCOUNT_ID } from '../../hooks/useMe'
import { useAuthStore } from '../../core/auth/authStore'
import { useR8T } from '../../core/i18n/extra/round8chat'
import { selfChatLabel } from './round8Model'
import { useEffect } from 'react'
import { usePhonebook, rememberPhonebookName } from '../contacts/phonebook'
import { addressBookNameFor } from '../calls/callerIdentity'
import { useT } from '../../core/i18n'
import { useBusinessOf } from '../business/useBusiness'

/**
 * Resolve a user's display name for the chat UI — WhatsApp-style, phone-number-first.
 *
 * Order of preference:
 *   1. the alias YOU saved for this person (the only "name" we ever show, because you chose it),
 *   2. their phone number (the default: we never show the name the other person set for themselves),
 *   3. a neutral fallback while the number is still loading / unavailable.
 *
 * The public profile (which carries the phone number) is fetched from /contacts/profile/{id} and
 * cached by react-query, so each person is fetched once. Pass null/undefined (e.g. for a group,
 * which has no single peer) to get a safe default.
 */
export function useDisplayName(id?: string | null): string {
  const { byId } = useContacts()
  const tr = useT()
  const r8 = useR8T()
  const myId = useAuthStore((s) => s.userId)
  const me = useMe()
  const contact = id ? byId.get(id) : undefined
  const q = useQuery({
    queryKey: ['profile', id],
    queryFn: () => usersApi.profile(id as string),
    enabled: !!id,
    // 29 Dec (tester row c: "phone number → Nobody takes too long to apply for others"): people who saved you hear
    // about the change at once (profile.updated); everyone else re-reads your profile within 2 minutes (was 10).
    staleTime: 2 * 60_000,
    retry: 1
  })
  const pbName = usePhonebook((s) => (id ? s.names[id] : undefined))
  // A business account has no phone number: show its business name (the name ExiWave verifies, not a self-chosen one).
  const business = useBusinessOf(id && q.data && !q.data.phoneNumber ? id : null)
  // Saved on this phone but not matched by the background sync yet (joined ExiWave recently, sync
  // quota, sync not run since contacts access was granted): look this one number up in the address
  // book directly. Exact E.164 match only; nothing leaves the phone; remembered for next time.
  const phone = q.data?.phoneNumber ?? null
  useEffect(() => {
    if (!id || !phone || contact?.alias || pbName) return
    let live = true
    void addressBookNameFor(phone).then((name) => { if (live && name) rememberPhonebookName(id, name) })
    return () => { live = false }
  }, [id, phone, contact?.alias, pbName])
  if (!id) return tr('common.unknown')
  // Message yourself: your own chat is "<your name> (You)".
  if (id === myId) return selfChatLabel(me.data?.displayName, r8('r8.self.you'))
  // 10 Dec: the official account has no real phone number (synthetic phone_hash) and isn't a saved
  // contact, so without this it fell all the way through to unsavedNameLabel() and showed "~ ExiWave"
  // (the tilde meaning "a name they chose, not one you saved") - wrong and confusing for a system account.
  if (id === OFFICIAL_ACCOUNT_ID) return 'ExiWave'
  // Your saved name wins — it's the one name you opted into.
  if (contact?.alias) return contact.alias
  // Then the name in your phone's address book (WhatsApp-style).
  if (pbName) return pbName
  if (business) return business.displayName
  // Otherwise show the phone number, never the other person's self-chosen display name.
  if (q.data?.phoneNumber) return q.data.phoneNumber
  if (q.isLoading) return '…'
  // 3 Dec: number hidden and not saved — show their own name the WhatsApp way, marked with "~" so it's clear
  // it's the name they chose, not one you saved. "ExiWave user" only when there's nothing at all.
  return unsavedNameLabel(q.data?.displayName) ?? tr('common.exiUser')
}

/** "~ Name" for a name the person chose themselves (not saved by you); null when blank. */
export function unsavedNameLabel(displayName: string | null | undefined): string | null {
  const n = (displayName ?? '').replace(/\s+/g, ' ').trim()
  return n ? `~ ${n}` : null
}

import * as Contacts from 'expo-contacts/legacy' // SDK 57: the root module's getContactsAsync throws at runtime
import type { QueryClient } from '@tanstack/react-query'
import type { ContactView } from '../../modules/types'
import { phonebookName } from '../contacts/phonebook'
import type { CallCandidate } from './voiceCall'
import { withSystemDialog } from '../security/systemDialogs'

/**
 * Who "call Neetha" can mean: the phone's address book (names + numbers, for the phone's dialer) and
 * the ExiWave contacts (for ExiWave calls). The address book is read on the phone only and cached for
 * a few minutes, so a second voice call doesn't re-read thousands of contacts.
 */
let cache: { at: number; list: CallCandidate[] } | null = null
const TTL = 5 * 60_000

export async function contactsPermission(ask: boolean): Promise<boolean> {
  try {
    const p = await Contacts.getPermissionsAsync()
    if (p.status === 'granted') return true
    if (!ask || !p.canAskAgain) return false
    return (await withSystemDialog(() => Contacts.requestPermissionsAsync())).status === 'granted'
  } catch { return false }
}

async function addressBook(): Promise<CallCandidate[] | 'denied'> {
  if (cache && Date.now() - cache.at < TTL) return cache.list
  if (!(await contactsPermission(false))) return 'denied'
  try {
    const { data } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Name] })
    const list: CallCandidate[] = []
    for (const c of data) {
      const name = (c.name || [c.firstName, c.lastName].filter(Boolean).join(' ')).trim()
      if (!name) continue
      // One number per person: the primary one, else a mobile, else the first (like tapping the contact).
      const nums = (c.phoneNumbers ?? []).filter((p) => (p.number ?? '').replace(/[^\d]/g, '').length >= 3)
      const best = nums.find((p) => p.isPrimary) ?? nums.find((p) => /mobile|cell|main/i.test(p.label ?? '')) ?? nums[0]
      if (!best?.number) continue
      list.push({ name, phone: best.number.replace(/[^\d+]/g, '') })
    }
    cache = { at: Date.now(), list }
    return list
  } catch { return 'denied' }
}

export function forgetCallContactsCache(): void { cache = null }

/** All candidates; `denied` = the address book couldn't be read (ExiWave contacts are still included). */
export async function loadCallCandidates(qc: QueryClient): Promise<{ list: CallCandidate[]; denied: boolean }> {
  const book = await addressBook()
  const exi = (qc.getQueryData<ContactView[]>(['contacts']) ?? [])
    .filter((c) => !c.blocked)
    .map((c) => ({ name: c.alias || phonebookName(c.userId) || c.displayName, userId: c.userId }))
    .filter((c) => !!c.name)
  return { list: [...(book === 'denied' ? [] : book), ...exi], denied: book === 'denied' }
}

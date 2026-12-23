import { useCallback, useEffect, useMemo, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Contacts from 'expo-contacts/legacy' // SDK 57: the root module's getContactsAsync throws at runtime
import { contactsApi, phoneDigest } from '../../modules/contacts'
import { toE164 } from '../../shared/phone'
import { ensureOwnCountry } from './ownCountry'
import { useContacts } from '../../hooks/useMe'
import { useAuthStore } from '../../core/auth/authStore'
import { matchAddressBook, type AddressBookMatch } from './phonebook'
import { useSavedContacts } from './savedContacts'
import { buildPeople, budgetLeft, staleMisses, type InvitePerson, type OnPerson } from '../home/listModel'

export { ensureOwnCountry }

/**
 * "Is this person on ExiWave?" for New Chat / Find contacts, fixing the cases where someone who HAS an
 * account showed "Invite":
 *  - the address book was matched before the app knew the user's own country, so "98480 12345" became
 *    +1… instead of +91… (wrong hash, no match). The own number is loaded first now.
 *  - a number checked as "not on ExiWave" was trusted for a week, so a friend who joined yesterday stayed
 *    under Invite. Opening the screen re-asks about misses older than 6 h; Refresh about misses older
 *    than 2 min — within a daily budget that leaves the server's discovery quota for normal syncs.
 * The phone-book cache itself (key, format, quotas) stays owned by phonebook.ts.
 */
const MATCH_KEY = 'exiwave.phonebook.matches' // same cache phonebook.ts keeps
const BUDGET_KEY = 'exiwave.discovery.recheck'
const ON_OPEN_MS = 6 * 60 * 60 * 1000
const ON_REFRESH_MS = 2 * 60 * 1000

function today(): string { return new Date().toISOString().slice(0, 10) }

async function expireStaleMisses(olderThanMs: number): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(MATCH_KEY)
    if (!raw) return
    const cache = JSON.parse(raw) as { checked?: Record<string, number>; hits?: Record<string, string> }
    const checked = cache.checked ?? {}
    const usedRaw = await AsyncStorage.getItem(BUDGET_KEY)
    const used = usedRaw ? (JSON.parse(usedRaw) as { day: string; count: number }) : null
    const day = today()
    const pick = staleMisses(checked, cache.hits ?? {}, Date.now(), olderThanMs, budgetLeft(used, day))
    if (!pick.length) return
    for (const d of pick) delete checked[d]
    await AsyncStorage.setItem(MATCH_KEY, JSON.stringify({ ...cache, checked }))
    await AsyncStorage.setItem(BUDGET_KEY, JSON.stringify({ day, count: (used && used.day === day ? used.count : 0) + pick.length }))
  } catch { /* the normal weekly re-check still applies */ }
}

/** Match the phone's address book now (`refresh`: the user asked, re-check recent misses too). */
export async function matchPhoneContacts(mode: 'open' | 'refresh' = 'open'): Promise<AddressBookMatch | 'denied'> {
  await ensureOwnCountry()
  await expireStaleMisses(mode === 'refresh' ? ON_REFRESH_MS : ON_OPEN_MS)
  return matchAddressBook()
}

export type PeopleState = 'loading' | 'ready' | 'denied' | 'error'

/**
 * Everyone New Chat lists: phone contacts on ExiWave (Message) and not (Invite), plus ExiWave contacts
 * added another way and numbers saved in ExiWave. Without contacts access the ExiWave contacts still show.
 */
export function usePeople(): { state: PeopleState; on: OnPerson[]; invite: InvitePerson[]; refreshing: boolean; reload: (mode?: 'open' | 'refresh') => Promise<void>; allow: () => Promise<void> } {
  const myId = useAuthStore((s) => s.userId)
  const { contacts } = useContacts()
  const saved = useSavedContacts((s) => s.items)
  const [state, setState] = useState<PeopleState>('loading')
  const [refreshing, setRefreshing] = useState(false)
  const [match, setMatch] = useState<AddressBookMatch | null>(null)

  const reload = useCallback(async (mode: 'open' | 'refresh' = 'open') => {
    if (mode === 'refresh') setRefreshing(true)
    try {
      const r = await matchPhoneContacts(mode)
      if (r === 'denied') { setMatch(null); setState('denied') } else { setMatch(r); setState('ready') }
    } catch { setState((s) => (s === 'loading' ? 'error' : s)) }
    finally { setRefreshing(false) }
    void linkSavedNumbers().catch(() => {})
  }, [])

  const allow = useCallback(async () => {
    const r = await Contacts.requestPermissionsAsync().catch(() => null)
    if (r?.status === 'granted') { setState('loading'); await reload('open') }
  }, [reload])

  // eslint-disable-next-line react-hooks/set-state-in-effect -- the first match flips the loading state by design
  useEffect(() => { void reload('open') }, [reload])

  const people = useMemo(() => buildPeople({
    entries: match?.entries ?? [],
    hits: match?.hits ?? {},
    contacts: contacts.filter((c) => !c.blocked).map((c) => ({ userId: c.userId, name: c.alias || c.displayName })),
    saved: saved.map((x) => ({ name: x.name, phone: x.phone, userId: x.userId })),
    myId
  }), [match, contacts, saved, myId])
  return { state, on: people.on, invite: people.invite, refreshing, reload, allow }
}

/** Numbers saved in ExiWave that joined since: link them to their account (few numbers, one call). */
async function linkSavedNumbers(): Promise<void> {
  const open = useSavedContacts.getState().items.filter((x) => !x.userId).slice(0, 50)
  if (!open.length) return
  const phones = open.map((x) => toE164(x.phone) ?? x.phone)
  const found = await contactsApi.discover(phones)
  if (!found.length) return
  const digests = await Promise.all(phones.map(phoneDigest))
  for (const m of found) {
    const i = digests.indexOf(m.digest)
    if (i >= 0) useSavedContacts.getState().link(open[i].phone, m.userId)
  }
}

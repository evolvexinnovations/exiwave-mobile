import * as Contacts from 'expo-contacts/legacy' // SDK 57: the root module's getContactsAsync throws at runtime
import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { contactsApi, phoneDigest } from '../../modules/contacts'
import type { DiscoveredContact } from '../../modules/types'
import { toE164 } from '../../shared/phone'
import { contactsToForget, prunePhonebookNames, type ForgottenName } from './phonebookPrune'

/**
 * WhatsApp-style naming: anyone whose number is in the PHONE'S address book is shown with the name
 * saved there, everywhere in the app (chats, calls, groups, games) — not their self-chosen name and
 * not a bare number. We sync the address book against /contacts/discover (hashed numbers only), keep
 * a userId → saved-name map on this phone, and refresh it on start, on foreground (≤ every 6 h) and
 * whenever the contacts screen is opened. Nothing about the address book leaves the phone unhashed.
 */
type State = { names: Record<string, string>; syncedAt: number; hydrated: boolean }
const KEY = 'exiwave.phonebook.names'
const ASKED_KEY = 'exiwave.phonebook.asked'
// 4 Dec: re-read the book on every return to the app (≥ 2 min apart) so a deleted contact loses its name quickly;
// discovery itself stays incremental (only new or week-old numbers are asked about), so this costs no server quota.
const MIN_INTERVAL = 2 * 60 * 1000
const MATCH_KEY = 'exiwave.phonebook.matches'
const RECHECK_MS = 7 * 24 * 60 * 60 * 1000 // a number not on ExiWave is asked about again after a week
const MAX_PER_SYNC = 2000                  // stays well inside the server's daily discovery quota

type MatchCache = { checked: Record<string, number>; hits: Record<string, string> }
async function loadMatchCache(): Promise<MatchCache> {
  try { const raw = await AsyncStorage.getItem(MATCH_KEY); if (raw) { const v = JSON.parse(raw) as MatchCache; return { checked: v.checked ?? {}, hits: v.hits ?? {} } } } catch { /* ignore */ }
  return { checked: {}, hits: {} }
}
async function saveMatchCache(c: MatchCache) { try { await AsyncStorage.setItem(MATCH_KEY, JSON.stringify(c)) } catch { /* ignore */ } }

export const usePhonebook = create<State>(() => ({ names: {}, syncedAt: 0, hydrated: false }))

export async function hydratePhonebook() {
  if (usePhonebook.getState().hydrated) return
  try {
    const raw = await AsyncStorage.getItem(KEY)
    if (raw) { const v = JSON.parse(raw) as { names: Record<string, string>; syncedAt: number }; usePhonebook.setState({ ...v, hydrated: true }); return }
  } catch { /* ignore */ }
  usePhonebook.setState({ hydrated: true })
}

/** Name saved in the phone book for this ExiWave user, if any. */
export function phonebookName(userId?: string | null): string | undefined {
  if (!userId) return undefined
  return usePhonebook.getState().names[userId]
}

/** Set by AppServices to invalidate the react-query contacts list after auto-adds. */
export let onContactsChanged: (() => void) | null = null
export function setOnContactsChanged(fn: () => void) { onContactsChanged = fn }

export type AddressBookEntry = { e164: string; name: string; digest: string }
export type AddressBookMatch = { entries: AddressBookEntry[]; hits: Record<string, string>; fresh: DiscoveredContact[]; forgotten: ForgottenName[]; names: Record<string, string> }

/**
 * Read the phone's address book and find who is on ExiWave — incrementally. The server allows about
 * 5,000 digests a day per user; re-sending a whole address book on every start/open used that up in a
 * few launches, every later lookup failed with "rate limited", and saved names never appeared. We now
 * remember which numbers were checked (and who they are), ask only about new or week-old ones, and keep
 * whatever a partial failure already learned. Also refreshes the userId → saved-name map used app-wide.
 * Returns 'denied' without contacts access. Nothing about the address book leaves the phone unhashed.
 */
export async function matchAddressBook(): Promise<AddressBookMatch | 'denied'> {
  const perm = await Contacts.getPermissionsAsync()
  if (perm.status !== 'granted') return 'denied'
  const { data } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Name] })
  const byE164 = new Map<string, string>()
  for (const c of data) {
    const name = (c.name ?? '').trim()
    for (const p of c.phoneNumbers ?? []) { const e = toE164(p.number); if (e && !byE164.has(e)) byE164.set(e, name) }
  }
  const e164s = [...byE164.keys()]
  const digests = await Promise.all(e164s.map(phoneDigest))
  const entries: AddressBookEntry[] = e164s.map((e, i) => ({ e164: e, name: byE164.get(e) || '', digest: digests[i] }))
  const cache = await loadMatchCache()
  const now = Date.now()
  const due = digests.filter((d) => !cache.checked[d] || now - cache.checked[d] > RECHECK_MS).slice(0, MAX_PER_SYNC)
  const fresh: DiscoveredContact[] = []
  try {
    await contactsApi.discoverDigests(due, (chunk, found) => {
      for (const d of chunk) { cache.checked[d] = now; delete cache.hits[d] }
      for (const m of found) { cache.hits[m.digest] = m.userId; fresh.push(m) }
    })
  } catch { /* quota / offline: keep what we learned; the rest is retried next time */ }
  await saveMatchCache(cache)
  const byDigest = new Map(entries.map((e) => [e.digest, e]))
  const names: Record<string, string> = {}
  for (const [d, userId] of Object.entries(cache.hits)) { const n = byDigest.get(d)?.name; if (n) names[userId] = n }
  // People deleted from the phone lose their saved name here (they show as a number again).
  const pruned = prunePhonebookNames(usePhonebook.getState().names, names, data.map((c) => c.name ?? ''), data.length)
  usePhonebook.setState({ names: pruned.names, syncedAt: Date.now() })
  await AsyncStorage.setItem(KEY, JSON.stringify({ names: pruned.names, syncedAt: Date.now() })).catch(() => {})
  const hits: Record<string, string> = {}
  for (const e of entries) if (cache.hits[e.digest]) hits[e.digest] = cache.hits[e.digest]
  return { entries, hits, fresh, forgotten: pruned.forgotten, names: pruned.names }
}

let inFlight: Promise<void> | null = null
/** Re-read the address book and match it; `force` ignores the 6 h interval. */
export function syncPhonebook(force = false): Promise<void> {
  if (inFlight) return inFlight
  const { syncedAt } = usePhonebook.getState()
  if (!force && Date.now() - syncedAt < MIN_INTERVAL) return Promise.resolve()
  inFlight = (async () => {
    try {
      const perm = await Contacts.getPermissionsAsync()
      if (perm.status !== 'granted' && perm.canAskAgain && !(await AsyncStorage.getItem(ASKED_KEY))) {
        // Ask once (like WhatsApp on first run) — contacts are what make names, statuses and "who's on
        // ExiWave" work. Declining is respected: we never ask again from here (Settings can).
        await AsyncStorage.setItem(ASKED_KEY, '1').catch(() => {})
        await Contacts.requestPermissionsAsync()
      }
      const r = await matchAddressBook()
      if (r === 'denied') return
      // Your address book IS your contact list (WhatsApp semantics): people saved on the phone who are on
      // ExiWave become ExiWave contacts automatically, under the saved name — so they can call/message you
      // under "contacts only" privacy and appear in every picker. Best effort, capped per sync.
      const nameOf = new Map(r.entries.map((e) => [e.digest, e.name]))
      const toAdd = r.fresh.filter((m) => !m.alreadyContact && nameOf.get(m.digest)).slice(0, 200)
      for (const m of toAdd) await contactsApi.add(m.userId, nameOf.get(m.digest)!).catch(() => {})
      // Deleted from the phone → no longer an ExiWave contact either, when the ExiWave name was just the phone's
      // copy (a name you changed inside ExiWave is kept). Their chats then show the number.
      let removed = 0
      if (r.forgotten.length) {
        const mine: { userId: string; alias?: string | null }[] = []
        for (let page = 0; page < 20; page++) {
          const p = await contactsApi.list(page, 100).catch(() => null)
          if (!p) break
          mine.push(...p.items)
          if (!p.hasNext) break
        }
        for (const userId of contactsToForget(r.forgotten, mine, r.names)) {
          await contactsApi.remove(userId).then(() => { removed++ }).catch(() => {})
        }
      }
      if (toAdd.length || removed || r.forgotten.length) onContactsChanged?.()
    } catch { /* offline or permission revoked — keep the previous map */ }
  })().finally(() => { inFlight = null })
  return inFlight
}

/** Record one userId → saved-name match found outside a full sync (e.g. an incoming caller). Persisted. */
export function rememberPhonebookName(userId: string, name: string) {
  const st = usePhonebook.getState()
  if (st.names[userId] === name) return
  const names = { ...st.names, [userId]: name }
  usePhonebook.setState({ names })
  void AsyncStorage.setItem(KEY, JSON.stringify({ names, syncedAt: st.syncedAt })).catch(() => {})
}

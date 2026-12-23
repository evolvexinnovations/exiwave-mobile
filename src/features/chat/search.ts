import { useEffect, useMemo, useRef, useState } from 'react'
import { searchMeansMe } from '../home/messageSearch'
import { r5Now } from '../../core/i18n/extra/r1205'
import * as Contacts from 'expo-contacts/legacy'
import { useQuery } from '@tanstack/react-query'
import { contactsApi, phoneDigest } from '../../modules/contacts'
import { usersApi } from '../../modules/users'
import type { ContactView, DiscoveredContact } from '../../modules/types'
import { toE164 } from '../../shared/phone'
import { queryClient } from '../../core/query'
import type { Me } from '../../modules/types'
import { rConNow } from '../../core/i18n/extra/r1123Contacts'
import { isSelfNumber, numberResult, type PersonResult, type SelfCheck } from './searchModel'

export type { PersonResult }

/**
 * Home search: one box that finds chats, ExiWave contacts, and people from the phone book —
 * and says for each person whether they're on ExiWave (→ chat) or not (→ invite), WhatsApp-style.
 *
 * Typing a number: it is normalised to E.164 and checked against /contacts/discover (hashed on
 * device). Typing a name: ExiWave contacts match by alias/name; phone-book contacts match by name and
 * their numbers are discovered in one batch. Results are debounced (350 ms) and cached per number.
 */
type PhoneEntry = { name: string; e164: string }

const discoverCache = new Map<string, DiscoveredContact | null>() // e164 -> match (null = not on ExiWave)
/** Numbers the server confirmed are this account's own (TC-324). */
const selfNumbers = new Set<string>()

function looksLikeNumber(q: string): boolean {
  const digits = q.replace(/\D/g, '')
  return digits.length >= 6 && digits.length >= q.replace(/[\s()+-]/g, '').length * 0.8
}

/** e164 → match; null = not on ExiWave; undefined = couldn't ask (offline / rate-limited: never guess "Invite"). */
async function discoverCached(e164s: string[]): Promise<Map<string, DiscoveredContact | null | undefined>> {
  const out = new Map<string, DiscoveredContact | null | undefined>()
  const missing = e164s.filter((e) => !discoverCache.has(e))
  if (missing.length) {
    // A failed lookup (offline / rate-limited) must not mark these numbers "not on ExiWave" for the session.
    let failed = false
    const res = await contactsApi.discoverFull(missing).catch(() => { failed = true; return { matches: [] as DiscoveredContact[], selfDigests: [] as string[] } })
    // The API returns digest→user; we need e164→user. Recompute digests to join.
    const digests = await Promise.all(missing.map(phoneDigest))
    if (!failed) missing.forEach((e, i) => {
      discoverCache.set(e, res.matches.find((m) => m.digest === digests[i]) ?? null)
      if (res.selfDigests.includes(digests[i].toLowerCase())) selfNumbers.add(e)
    })
  }
  for (const e of e164s) out.set(e, discoverCache.has(e) ? discoverCache.get(e) : undefined)
  return out
}

/** Your own number, normalised — from the profile (fetched if it isn't loaded yet; offline → null). */
async function myE164(): Promise<string | null> {
  let me = queryClient.getQueryData<Me>(['me'])
  if (!me) { try { me = await queryClient.fetchQuery({ queryKey: ['me'], queryFn: usersApi.me, staleTime: 5 * 60_000 }) } catch { me = undefined } }
  return me?.phoneNumber ? toE164(me.phoneNumber) : null
}

/** Phone book, loaded once per session (only if permission was already granted — search never prompts). */
function usePhoneBook(enabled: boolean) {
  return useQuery({
    queryKey: ['phonebook'],
    enabled,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<{ granted: boolean; entries: PhoneEntry[] }> => {
      const perm = await Contacts.getPermissionsAsync()
      if (perm.status !== 'granted') return { granted: false, entries: [] }
      const { data } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Name] })
      const seen = new Set<string>()
      const out: PhoneEntry[] = []
      for (const c of data) {
        const name = (c.name ?? '').trim()
        for (const p of c.phoneNumbers ?? []) {
          const e164 = toE164(p.number)
          if (!e164 || seen.has(e164)) continue
          seen.add(e164)
          out.push({ name: name || e164, e164 })
        }
      }
      return { granted: true, entries: out }
    }
  })
}

export function useGlobalSearch(query: string, exiContacts: ContactView[], myId: string | null) {
  const q = query.trim()
  const active = q.length >= 2
  const phoneBook = usePhoneBook(active)
  const [people, setPeople] = useState<PersonResult[]>([])
  const [resolving, setResolving] = useState(false)
  const seq = useRef(0)
  // Leaving search clears the results (adjusted during render, not in the effect below).
  const [wasActive, setWasActive] = useState(active)
  if (wasActive !== active) { setWasActive(active); if (!active) { setPeople([]); setResolving(false) } }

  // ExiWave contacts matching by alias / display name (instant, no network).
  const contactHits = useMemo(() => {
    if (!active) return []
    const lq = q.toLowerCase()
    return exiContacts.filter((c) => c.userId !== myId && (`${c.alias ?? ''} ${c.displayName}`.toLowerCase().includes(lq)))
  }, [active, q, exiContacts, myId])

  useEffect(() => {
    const my = ++seq.current
    if (!active) return
    const timer = setTimeout(async () => {
      setResolving(true)
      try {
        const results: PersonResult[] = []
        const known = new Set(contactHits.map((c) => c.userId))
        const lq = q.toLowerCase()
        const numberMode = looksLikeNumber(q)

        const chk: SelfCheck = { myId, myE164: await myE164(), serverSelf: selfNumbers }
        const me = rConNow('rcon.self.me')

        // 0) "you" / "me" / "Me (You)" / "Message yourself" / my own name → my own chat, first (6 Dec).
        if (myId && searchMeansMe(q, ['you', 'me', rConNow('rcon.self.me'), r5Now('r5.me.label'), r5Now('r5.me.sub'), queryClient.getQueryData<{ displayName?: string }>(['me'])?.displayName])) {
          known.add(myId)
          results.push({ kind: 'on', userId: myId, name: r5Now('r5.me.label'), phone: chk.myE164 ?? null, isContact: true, self: true })
        }

        // 1) A typed number → exactly one answer: you ("Me"), someone on ExiWave, or Invite (TC-324).
        if (numberMode) {
          const e164 = toE164(q)
          if (e164) {
            const m = (await discoverCached([e164])).get(e164)
            const local = phoneBook.data?.entries.find((p) => p.e164 === e164)
            const alias = m ? exiContacts.find((c) => c.userId === m.userId)?.alias : null
            const r = numberResult(e164, chk, m, { alias, phoneBook: local?.name, me })
            if (r) { results.push(r); if (r.kind === 'on') known.add(r.userId) }
          }
        }

        // 2) Phone-book names (and partial numbers) → discover in one batch, cap at 25.
        const pbHits = (phoneBook.data?.entries ?? [])
          .filter((p) => p.name.toLowerCase().includes(lq) || (numberMode && p.e164.replace(/\D/g, '').includes(q.replace(/\D/g, ''))))
          .slice(0, 25)
        if (pbHits.length) {
          const found = await discoverCached(pbHits.map((p) => p.e164))
          for (const p of pbHits) {
            const m = found.get(p.e164)
            if (results.some((r) => r.phone === p.e164)) continue
            // Your own number saved in the phone ("Me"): yourself, never an invitation (TC-324).
            if (isSelfNumber(p.e164, chk)) {
              if (myId && !known.has(myId)) { known.add(myId); results.push({ kind: 'on', userId: myId, name: p.name || me, phone: p.e164, isContact: true, self: true }) }
              continue
            }
            if (m === undefined) continue // couldn't check: no guess
            if (m) {
              if (m.userId === myId || known.has(m.userId)) continue
              known.add(m.userId)
              results.push({ kind: 'on', userId: m.userId, name: p.name, phone: p.e164, isContact: m.alreadyContact })
            } else {
              results.push({ kind: 'invite', name: p.name, phone: p.e164 })
            }
          }
        }

        // 3) ExiWave contacts matched by name: attach their number for display (cached profile fetch).
        const contactRows: PersonResult[] = await Promise.all(contactHits.map(async (c) => {
          let phone: string | null = null
          try {
            const p = await queryClient.fetchQuery({ queryKey: ['profile', c.userId], queryFn: () => usersApi.profile(c.userId), staleTime: 10 * 60_000 })
            phone = p.phoneNumber
          } catch { /* offline */ }
          return { kind: 'on' as const, userId: c.userId, name: c.alias || c.displayName, phone, isContact: true }
        }))

        if (seq.current === my) setPeople([...contactRows, ...results])
      } finally {
        if (seq.current === my) setResolving(false)
      }
    }, 350)
    return () => clearTimeout(timer)
  }, [active, q, contactHits, phoneBook.data, exiContacts, myId])

  return { active, people, resolving: resolving || (active && phoneBook.isLoading), phoneBookDenied: active && phoneBook.data?.granted === false }
}

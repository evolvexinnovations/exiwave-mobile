import { useEffect, useState } from 'react'
import * as Contacts from 'expo-contacts/legacy' // SDK 57: the root module's getContactsAsync throws at runtime
import { useQuery } from '@tanstack/react-query'
import { usersApi } from '../../modules/users'
import { useContacts } from '../../hooks/useMe'
import { usePhonebook, hydratePhonebook, rememberPhonebookName } from '../contacts/phonebook'
import { toE164 } from '../../shared/phone'
import { useCxT } from '../../core/i18n/extra/callx'
import { pickCallerName, type CallerName } from './callerName'

/**
 * Who is calling, for the incoming / outgoing / active call screens.
 *
 * The caller's id comes from the authenticated signalling payload (never from a name in it). We fetch
 * their verified number from the server profile and, if contacts access is ALREADY granted (we never
 * prompt during a call), look that exact number up in the phone's address book. That catches people
 * you saved who joined ExiWave after the last background contact sync — the reason saved callers
 * showed as "Unknown": the call screen only knew the synced map and ExiWave contacts, with no
 * fallback. A match is cached so the next call is instant. Nothing about the address book is uploaded.
 */
let abCache: { at: number; map: Map<string, string> } | null = null
let abLoading: Promise<Map<string, string> | null> | null = null
const AB_TTL = 10 * 60_000

async function addressBook(): Promise<Map<string, string> | null> {
  if (abCache && Date.now() - abCache.at < AB_TTL) return abCache.map
  if (abLoading) return abLoading
  abLoading = (async () => {
    try {
      const perm = await Contacts.getPermissionsAsync()
      if (perm.status !== 'granted') return null
      const { data } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Name] })
      const map = new Map<string, string>()
      for (const c of data) {
        const name = (c.name ?? '').trim(); if (!name) continue
        for (const p of c.phoneNumbers ?? []) { const e = toE164(p.number); if (e && !map.has(e)) map.set(e, name) }
      }
      abCache = { at: Date.now(), map }
      return map
    } catch { return null } finally { abLoading = null }
  })()
  return abLoading
}

/** Saved address-book name for this exact number, or null (no permission / not saved / bad number). */
export async function addressBookNameFor(phone: string | null | undefined): Promise<string | null> {
  const e = toE164(phone)
  if (!e) return null
  const map = await addressBook()
  return map?.get(e) ?? null
}

export function useCallerIdentity(userId: string | null | undefined): CallerName {
  const cx = useCxT()
  const { byId } = useContacts()
  const pbName = usePhonebook((s) => (userId ? s.names[userId] : undefined))
  const hydrated = usePhonebook((s) => s.hydrated)
  useEffect(() => { void hydratePhonebook() }, [])
  const profile = useQuery({ queryKey: ['profile', userId], queryFn: () => usersApi.profile(userId as string), enabled: !!userId, staleTime: 10 * 60_000, retry: 1 })
  const alias = userId ? byId.get(userId)?.alias ?? null : null
  const [ab, setAb] = useState<{ phone: string; name: string | null } | null>(null)
  const phone = profile.data?.phoneNumber ?? null
  useEffect(() => {
    if (!userId || !phone || alias || pbName) return
    let live = true
    void addressBookNameFor(phone).then((name) => {
      if (!live) return
      setAb({ phone, name })
      if (name) rememberPhonebookName(userId, name)
    })
    return () => { live = false }
  }, [userId, phone, alias, pbName])
  // Bounded wait: never hang on "ExiWave call" if the network or address book is slow.
  const [timedOutFor, setTimedOutFor] = useState<string | null>(null)
  useEffect(() => { const t = setTimeout(() => setTimedOutFor(userId ?? null), 4000); return () => clearTimeout(t) }, [userId])
  const timedOut = !!userId && timedOutFor === userId
  const loading = !timedOut && (!hydrated || profile.isLoading || (!!phone && !alias && !pbName && ab?.phone !== phone))
  // 18 Dec (owner): no caller id at all (a group or link call still connecting) is not an "Unknown caller".
  if (!userId) return { title: cx('cx.exiCall'), subtitle: null, source: 'loading' }
  return pickCallerName(
    { alias, phonebookName: pbName, addressBookName: ab?.phone === phone ? ab?.name : null, exiName: profile.data?.displayName, phone, loading },
    { notInContacts: cx('cx.notInContacts'), unknownCaller: cx('cx.unknownCaller'), exiCall: cx('cx.exiCall') }
  )
}

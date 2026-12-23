// Pure caller-identity decision (no React Native) so the priority and anti-impersonation rules are unit-tested.
//
// Priority:  1. the name YOU saved (ExiWave alias or the phone's address book, matched by exact E.164)
//            2. the caller's ExiWave profile name — always marked "Not in your contacts" with their number,
//               because anyone can type any display name (no "Mom" impersonation)
//            3. the verified phone number
//            4. "Unknown caller" — only when nothing could be resolved AND the lookups have finished.
// While lookups are still running we show a neutral "ExiWave call", never "Unknown".

export type CallerSources = {
  alias?: string | null          // ExiWave contact alias you set
  phonebookName?: string | null  // saved name from the phone's address book (cached match)
  addressBookName?: string | null // saved name found by an on-demand address-book lookup for this call
  exiName?: string | null        // the caller's self-chosen ExiWave display name
  phone?: string | null          // the caller's verified number (server profile)
  loading?: boolean
}

export type CallerName = { title: string; subtitle: string | null; source: 'saved' | 'exi' | 'phone' | 'unknown' | 'loading' }

export function pickCallerName(s: CallerSources, words: { notInContacts: string; unknownCaller: string; exiCall: string }): CallerName {
  const clean = (v?: string | null) => (v ?? '').trim() || null
  const saved = clean(s.alias) ?? clean(s.phonebookName) ?? clean(s.addressBookName)
  if (saved) return { title: saved, subtitle: null, source: 'saved' }
  const phone = clean(s.phone)
  const exi = clean(s.exiName)
  if (exi) return { title: exi, subtitle: phone ? `${words.notInContacts} · ${phone}` : words.notInContacts, source: 'exi' }
  if (phone) return { title: phone, subtitle: words.notInContacts, source: 'phone' }
  if (s.loading) return { title: words.exiCall, subtitle: null, source: 'loading' }
  return { title: words.unknownCaller, subtitle: null, source: 'unknown' }
}

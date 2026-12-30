/**
 * Pure rules for writing a contact saved in ExiWave into the PHONE's address book (tester rows 44, 80,
 * 121–125, 23 Nov). No react-native imports — tested in test/r1123-contacts.test.ts.
 *
 *  - Duplicates are found by the NORMALISED number (E.164), so "098480 12345", "+91 98480-12345" and
 *    "9848012345" are the same person: the existing phone contact is updated, never duplicated.
 *  - The name is the one typed in ExiWave, so ExiWave and the phone's Contacts app show the same name.
 */

/** One phone-book contact as read from the address book (raw numbers, any format). */
export type PhoneBookContact = { id: string; name: string; numbers: string[] }

export type PhoneWritePlan =
  | { action: 'add' }
  | { action: 'update'; id: string; from: string }
  | { action: 'none'; id: string }

/** Outcome of writing to the phone's address book. */
export type PhoneSyncResult = 'added' | 'updated' | 'unchanged' | 'denied' | 'failed' | 'unavailable'

/** Names compared the way people read them: case, spacing and accents don't make a different name. */
export function sameName(a: string | null | undefined, b: string | null | undefined): boolean {
  const n = (s: string | null | undefined) => (s ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
  return n(a) === n(b) && n(a) !== ''
}

/** A clean contact name (one line, single spaces, ≤ 80 chars — the server's alias limit). */
export function cleanName(name: string | null | undefined): string {
  return (name ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
}

/** First / last name for the address book ("Swetha Sirikonda" → Swetha + Sirikonda). */
export function splitName(name: string): { firstName: string; lastName?: string } {
  const parts = cleanName(name).split(' ').filter(Boolean)
  if (parts.length <= 1) return { firstName: parts[0] ?? '' }
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') }
}

/** The phone contact that already has this number (after normalising every stored number), if any. */
export function findPhoneDuplicate(entries: PhoneBookContact[], e164: string, normalise: (raw: string) => string | null, preferName?: string): PhoneBookContact | null {
  if (!e164) return null
  // When the number is already saved more than once, the entry with the same name wins (nothing to change).
  let first: PhoneBookContact | null = null
  for (const c of entries) {
    if (!c.numbers.some((raw) => normalise(raw) === e164)) continue
    if (preferName && sameName(c.name, preferName)) return c
    if (!first) first = c
  }
  return first
}

/** What to do in the address book: add a new contact, rename the existing one, or nothing. */
export function planPhoneWrite(entries: PhoneBookContact[], name: string, e164: string, normalise: (raw: string) => string | null): PhoneWritePlan {
  const dup = findPhoneDuplicate(entries, e164, normalise, name)
  if (!dup) return { action: 'add' }
  if (sameName(dup.name, name)) return { action: 'none', id: dup.id }
  return { action: 'update', id: dup.id, from: dup.name }
}

/** Outcome of "save contact" across ExiWave and the phone. */
export type SaveOutcome = {
  /** contact = in your ExiWave contacts (on ExiWave); local = number kept in ExiWave (not on ExiWave yet); failed = not saved */
  exi: 'contact' | 'local' | 'failed'
  /** Already in your ExiWave contacts before this save (the name was updated, nothing duplicated). */
  exiExisted: boolean
  /** null = not asked to write to the phone. */
  phone: PhoneSyncResult | null
  userId: string | null
  e164: string
  name: string
}

/** The lines to show after saving, as string keys (see r1123Contacts.ts). Pure, so it can be tested. */
export type OutcomeLine =
  | 'rcon.out.exiSaved' | 'rcon.out.exiUpdated' | 'rcon.out.exiLocal' | 'rcon.out.exiFailed'
  | 'rcon.out.phoneAdded' | 'rcon.out.phoneUpdated' | 'rcon.out.phoneSame'
  | 'rcon.out.phoneDenied' | 'rcon.out.phoneFailed' | 'rcon.out.phoneUnavailable'

export function outcomeLines(o: SaveOutcome): OutcomeLine[] {
  const out: OutcomeLine[] = []
  out.push(o.exi === 'failed' ? 'rcon.out.exiFailed' : o.exi === 'local' ? 'rcon.out.exiLocal' : o.exiExisted ? 'rcon.out.exiUpdated' : 'rcon.out.exiSaved')
  switch (o.phone) {
    case 'added': out.push('rcon.out.phoneAdded'); break
    case 'updated': out.push('rcon.out.phoneUpdated'); break
    case 'unchanged': out.push('rcon.out.phoneSame'); break
    case 'denied': out.push('rcon.out.phoneDenied'); break
    case 'failed': out.push('rcon.out.phoneFailed'); break
    case 'unavailable': out.push('rcon.out.phoneUnavailable'); break
    default: break
  }
  return out
}

/** Did phone sync fail in a way the user must be told about (shown as a warning, not a success)? */
export function phoneSyncFailed(r: PhoneSyncResult | null): boolean {
  return r === 'denied' || r === 'failed'
}

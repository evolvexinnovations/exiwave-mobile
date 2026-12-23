/**
 * Pure rules for the Contact Info screen and the unknown-sender card (rows 24, 53, 72, 77–79, 23 Nov).
 * No react-native imports — tested in test/r1123-contacts.test.ts.
 */

/** Names you gave this person, in the order WhatsApp uses them. */
export type SavedNames = {
  /** Your ExiWave alias (server contact). */
  alias?: string | null
  /** The name in your phone's address book. */
  phonebook?: string | null
  /** A name saved in ExiWave from a shared card / Add contact (kept on this phone). */
  saved?: string | null
}

/** The name you saved, if any (alias → phone book → saved in ExiWave). */
export function savedNameOf(n: SavedNames): string | null {
  const pick = [n.alias, n.phonebook, n.saved].find((x) => !!x && !!x.trim())
  return pick ? pick.trim() : null
}

/**
 * "Unknown number" = you never saved a name for it. Such a contact shows "Add to Contacts", never
 * "Edit Name" (rows 77–78) — even when the server lists them as an ExiWave contact without a name
 * (e.g. added automatically when a chat was opened).
 */
export function isUnknownNumber(n: SavedNames): boolean {
  return savedNameOf(n) === null
}

/** Title on Contact Info: your saved name, else the number, else a neutral fallback. */
export function contactTitle(n: SavedNames, number: string | null | undefined, fallback: string): string {
  return savedNameOf(n) ?? (number || fallback)
}

/** Same subscriber? Both sides normalised by the caller's E.164 function (exact match, never a suffix). */
export function isOwnNumber(query: string, myPhone: string | null | undefined, toE164: (raw: string) => string | null): boolean {
  if (!myPhone || !query) return false
  const digits = query.replace(/\D/g, '')
  if (digits.length < 6) return false
  const a = toE164(query), b = toE164(myPhone)
  return !!a && !!b && a === b
}

export type CommonGroup = { id: string; name: string }

/** "Evolve X Innovations", "A, B", "A, B and 3 more" — or the "No common groups" text. */
export function commonGroupsLine(groups: CommonGroup[] | null | undefined, none: string, more: (n: number) => string, maxNames = 2): string {
  const list = (groups ?? []).map((g) => g.name.trim()).filter(Boolean)
  if (!list.length) return none
  if (list.length <= maxNames) return list.join(', ')
  return `${list.slice(0, maxNames).join(', ')} ${more(list.length - maxNames)}`
}

/** Mute choices shown on Contact Info (hours; 'always' = until you unmute). */
export const MUTE_CHOICES: (number | 'always')[] = [8, 24 * 7, 'always']

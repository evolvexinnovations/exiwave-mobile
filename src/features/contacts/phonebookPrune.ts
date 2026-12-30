import { sameName } from './phoneSyncModel'

/**
 * 4 Dec (owner): a contact deleted from the phone's address book must lose its name in ExiWave too, so the
 * chat shows only the number again (WhatsApp). Pure rules — no react-native imports; tested in
 * test/owner-1204.test.ts.
 */
export type ForgottenName = { userId: string; name: string }

/**
 * The userId → saved-name map after a fresh read of the address book.
 *  - `matched`: names the sync just matched (number still in the book) — always kept, with the current name.
 *  - `prev`: the map before. An entry not re-matched is kept only while that name is still in the book
 *    (it came from a one-off look-up, e.g. an incoming caller, and the sync hasn't asked about it yet).
 *    Otherwise the person was deleted from the phone: their name is dropped and reported.
 *  - A read that came back empty while we knew many names is treated as a failed read: nothing is dropped.
 */
export function prunePhonebookNames(prev: Record<string, string>, matched: Record<string, string>, bookNames: string[], bookSize: number): { names: Record<string, string>; forgotten: ForgottenName[] } {
  if (bookSize === 0 && Object.keys(prev).length > 5) return { names: { ...prev, ...matched }, forgotten: [] }
  const inBook = new Set(bookNames.map(norm).filter(Boolean))
  const names: Record<string, string> = { ...matched }
  const forgotten: ForgottenName[] = []
  for (const [userId, name] of Object.entries(prev)) {
    if (userId in names) continue
    if (inBook.has(norm(name))) names[userId] = name
    else forgotten.push({ userId, name })
  }
  return { names, forgotten }
}

/**
 * ExiWave contacts to remove because they only existed as a copy of a phone contact that is gone: the saved
 * ExiWave name is the same as the deleted phone name. A contact you renamed inside ExiWave, or one that is
 * still in the phone book under the same number, is kept.
 */
export function contactsToForget(forgotten: ForgottenName[], contacts: { userId: string; alias?: string | null }[], stillMatched: Record<string, string>): string[] {
  const byId = new Map(contacts.map((c) => [c.userId, c]))
  const out: string[] = []
  for (const f of forgotten) {
    if (f.userId in stillMatched) continue
    const c = byId.get(f.userId)
    if (c && (!c.alias || sameName(c.alias, f.name))) out.push(f.userId)
  }
  return out
}

function norm(s: string | null | undefined): string {
  return (s ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
}

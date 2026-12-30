/**
 * Saved names from this phone's address book, shared end-to-end encrypted with MY OTHER devices only
 * (ExiWave Web, a tablet) so they show "Sita Devi" instead of a bare number — like WhatsApp Web does.
 * Only userId → saved name for people who are on ExiWave; never numbers, never the rest of the address book.
 * Pure helpers; the sending lives in phonebookShare.ts.
 */
export const PHONEBOOK_TYPE = 'phonebook'
export const MAX_SHARED_NAMES = 3000
const UUID = /^[0-9a-f-]{36}$/i

export function phonebookPayload(names: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  let n = 0
  for (const id of Object.keys(names).sort()) {
    const v = typeof names[id] === 'string' ? names[id].trim().slice(0, 80) : ''
    if (!UUID.test(id) || !v) continue
    out[id] = v
    if (++n >= MAX_SHARED_NAMES) break
  }
  return out
}

/** Changes when the names or the set of my other devices change (a newly linked web then gets the list). */
export function phonebookFingerprint(payload: Record<string, string>, otherDeviceIds: string[]): string {
  const s = JSON.stringify(payload) + '|' + [...otherDeviceIds].sort().join(',')
  let h1 = 0x811c9dc5, h2 = 0
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0; h2 = (h2 * 31 + c) >>> 0 }
  return h1.toString(16) + '.' + h2.toString(16) + '.' + s.length
}

/**
 * Secret code for locked chats (WhatsApp): an optional 4–20 character code. When set, the "Locked
 * chats" entry is hidden from the chat list and typing the exact code in the search box reveals it.
 *
 * Only a salted SHA-256 hash is ever stored (in the phone's secure storage); the code itself is never
 * kept. Pure helpers here (the digest function is injected so tests can use Node's crypto).
 */
export const SECRET_MIN = 4
export const SECRET_MAX = 20

/** Length in characters as people count them (an emoji is one), not UTF-16 units. */
export function codeLength(code: string): number {
  return Array.from(code).length
}

export function validateSecretCode(code: string): 'ok' | 'length' {
  const n = codeLength(code)
  return n >= SECRET_MIN && n <= SECRET_MAX ? 'ok' : 'length'
}

/** Could this search text be the code? (Avoids hashing on every keystroke of a normal search.) */
export function mightBeSecret(text: string): boolean {
  return validateSecretCode(text) === 'ok'
}

export type Sha256Hex = (input: string) => Promise<string>
export type StoredSecret = { v: 1; salt: string; hash: string }

export function secretInput(salt: string, code: string): string {
  return `exiwave-chatlock-v1:${salt}:${code}`
}

export async function makeStoredSecret(code: string, salt: string, sha256: Sha256Hex): Promise<StoredSecret> {
  if (validateSecretCode(code) !== 'ok') throw new Error('LENGTH')
  return { v: 1, salt, hash: (await sha256(secretInput(salt, code))).toLowerCase() }
}

/** Compare without an early exit (no timing hint about how much of the hash matched). */
export function sameHex(a: string, b: string): boolean {
  const x = a.toLowerCase(), y = b.toLowerCase()
  let diff = x.length ^ y.length
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0)
  return diff === 0
}

export async function checkSecret(code: string, stored: StoredSecret | null, sha256: Sha256Hex): Promise<boolean> {
  if (!stored || validateSecretCode(code) !== 'ok') return false
  return sameHex(await sha256(secretInput(stored.salt, code)), stored.hash)
}

export function parseStoredSecret(raw: string | null | undefined): StoredSecret | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as StoredSecret
    return v && v.v === 1 && typeof v.salt === 'string' && typeof v.hash === 'string' && /^[0-9a-f]{64}$/i.test(v.hash) ? v : null
  } catch { return null }
}

export function bytesToHex(b: Uint8Array): string {
  let s = ''
  for (const x of b) s += x.toString(16).padStart(2, '0')
  return s
}

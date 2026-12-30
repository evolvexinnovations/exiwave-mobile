// ---- recovery key display: 32 bytes ↔ 64 hex characters, shown in groups of 4 ----
export function keyToRecoveryString(key: Uint8Array): string {
  const hex = Array.from(key, (b) => b.toString(16).padStart(2, '0')).join('')
  return hex.match(/.{1,4}/g)!.join(' ')
}
/**
 * Read a recovery key however it was saved or typed:
 *  - spaces anywhere (or none), dashes, dots, line breaks, upper/lower case;
 *  - the whole shared message pasted back ("ExiWave backup recovery key:\n1a2b 3c4d …"): words are dropped
 *    word by word (any word with a letter outside a–f isn't part of the key), so their a–f letters no longer
 *    sneak in and make a correct key look wrong;
 *  - look-alikes inside the key: O→0, I/l→1.
 */
export function recoveryStringToKey(s: string): Uint8Array | null {
  const text = (s ?? '').normalize('NFKC')
  const KEYISH = /^[0-9a-fA-FoOiIlL|]+$/
  const hex = text
    .split(/[\s,;:\-_.\/\\|]+/)               // every separator people use, including none
    .filter((w) => w.length > 0 && KEYISH.test(w)) // keep only words that can be part of the key
    .join('')
    .replace(/[oO]/g, '0').replace(/[iIlL|]/g, '1')
    .toLowerCase()
  if (hex.length !== 64 || !/^[0-9a-f]{64}$/.test(hex)) return null
  const out = new Uint8Array(32)
  for (let i = 0; i < 32; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

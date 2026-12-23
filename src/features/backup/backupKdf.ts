// Backup key derivation and wrapping — a pure module (no expo-crypto / native RN import), so it is
// unit-tested directly with `tsx` the same way recoveryKey.ts is, without pulling in react-native.
// tweetnacl.randomBytes works out of the box under plain Node (it falls back to Node's own
// crypto.randomBytes); only React Native needs the explicit nacl.setPRNG(...) that crypto.ts does.
import nacl from 'tweetnacl'
import { encodeBase64, decodeBase64, decodeUTF8 } from 'tweetnacl-util'
import { scrypt } from '@noble/hashes/scrypt.js'

/** @deprecated kept only so old (kdf: 'pbkdf2') backups still open. Never used for new backups. */
export const KDF_ITERATIONS = 12_000

// M-05 fix: 12,000 rounds of salted SHA-512 is fast on GPUs/ASICs (no memory cost), so an attacker who
// obtains a backup file can brute-force weak passwords offline far faster than a phone can derive the
// key once. scrypt is memory-hard: cheap to run once on a phone, expensive to parallelize in bulk on
// an attacker's hardware. N=2^15 (32 MiB), r=8, p=1 costs roughly half a second on a mid-range phone —
// in the range the finding's own validation criterion asks for; tune on real target hardware before release.
export const SCRYPT_N = 1 << 15
export const SCRYPT_R = 8
export const SCRYPT_P = 1

export function randomKey(): Uint8Array { return nacl.randomBytes(32) }
export function randomSalt(): Uint8Array { return nacl.randomBytes(16) }

export function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length)
  out.set(a); out.set(b, a.length)
  return out
}

/** @deprecated the old KDF (salted, iterated SHA-512 chain). Kept only to open pre-existing backups. */
export function deriveKeyPbkdf2(password: string, salt: Uint8Array, iterations = KDF_ITERATIONS): Uint8Array {
  const pwd = decodeUTF8(password.normalize('NFKC'))
  let h = nacl.hash(concat(salt, pwd))
  for (let i = 0; i < iterations; i++) h = nacl.hash(concat(h, salt))
  return h.slice(0, 32)
}

/** The current KDF: scrypt, memory-hard. Used for every backup created from now on. */
export function deriveKeyScrypt(password: string, salt: Uint8Array, n = SCRYPT_N, r = SCRYPT_R, p = SCRYPT_P): Uint8Array {
  const pwd = decodeUTF8(password.normalize('NFKC'))
  return scrypt(pwd, salt, { N: n, r, p, dkLen: 32 })
}

/** Authenticated encryption with a fresh nonce; output = nonce ‖ box. */
export function seal(key: Uint8Array, data: Uint8Array): Uint8Array {
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength)
  return concat(nonce, nacl.secretbox(data, nonce, key))
}
export function open(key: Uint8Array, sealed: Uint8Array): Uint8Array | null {
  if (sealed.length <= nacl.secretbox.nonceLength) return null
  const nonce = sealed.slice(0, nacl.secretbox.nonceLength)
  return nacl.secretbox.open(sealed.slice(nacl.secretbox.nonceLength), nonce, key)
}

/** What the header stores to unwrap the backup key later. `kdf` makes this a tagged union, so old
 *  backups (kdf omitted or 'pbkdf2') and new ones (kdf: 'scrypt') are both unambiguous to read. */
export type WrappedKey =
  | { kdf?: 'pbkdf2'; salt: string; iterations: number; wrappedKey: string }
  | { kdf: 'scrypt'; salt: string; n: number; r: number; p: number; wrappedKey: string }

/** Wrap the backup key under a password; returns what the header must carry to unwrap it later.
 *  Always uses the current (scrypt) KDF — only `unwrapKey` still understands the old one. */
export function wrapKey(backupKey: Uint8Array, password: string): WrappedKey {
  const salt = randomSalt()
  const kek = deriveKeyScrypt(password, salt)
  return { kdf: 'scrypt', salt: encodeBase64(salt), n: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, wrappedKey: encodeBase64(seal(kek, backupKey)) }
}
export function unwrapKey(password: string, w: WrappedKey): Uint8Array | null {
  const kek = w.kdf === 'scrypt'
    ? deriveKeyScrypt(password, decodeBase64(w.salt), w.n, w.r, w.p)
    : deriveKeyPbkdf2(password, decodeBase64(w.salt), w.iterations)
  return open(kek, decodeBase64(w.wrappedKey))
}

import nacl from 'tweetnacl'
import * as Crypto from 'expo-crypto'
import { decodeUTF8, encodeUTF8 } from 'tweetnacl-util'

/**
 * Backup encryption — WhatsApp-style "end-to-end encrypted backup". The whole backup is encrypted ON
 * THE PHONE with a random 256-bit backup key before upload; ExiWave's servers only ever store opaque
 * bytes. The key is protected for recovery two ways: wrapped under a password-derived key (stored
 * in the backup's plaintext header), and shown once to the user as a 64-character recovery key.
 * Built only on TweetNaCl's audited secretbox (XSalsa20-Poly1305), SHA-512 and (since the M-05 fix)
 * @noble/hashes' scrypt — a pure-JS, audited, dependency-free implementation with no native module to
 * link, so it runs the same in tests, Expo Go and a release build. The KDF/wrap logic itself lives in
 * backupKdf.ts, a pure module with no expo-crypto import, so it can be unit-tested directly with tsx
 * (see test/backup.crypto.test.ts) the same way recoveryKey.ts already is.
 */
nacl.setPRNG((out, n) => { out.set(Crypto.getRandomBytes(n)) })

const MAGIC = decodeUTF8('EXIWB1\n')

export {
  KDF_ITERATIONS, SCRYPT_N, SCRYPT_R, SCRYPT_P,
  randomKey, randomSalt, deriveKeyPbkdf2, deriveKeyScrypt, seal, open, wrapKey, unwrapKey,
  type WrappedKey,
} from './backupKdf'
import { concat } from './backupKdf'
import type { WrappedKey } from './backupKdf'

// Recovery key text ↔ bytes lives in a pure module (unit-tested without native crypto).
export { keyToRecoveryString, recoveryStringToKey } from './recoveryKey'

/** On-disk/upload format: MAGIC ‖ JSON header ‖ "\n" ‖ sealed payload. The header is plaintext metadata only.
 *  `v` stays 1 (the manifest envelope format hasn't changed); which KDF protects the key is carried by
 *  the wrapped-key fields themselves (`kdf` is absent/'pbkdf2' for backups made before this fix, 'scrypt'
 *  for ones made after) so old backup files keep restoring with no version bump needed. */
export type BackupHeader = { v: 1; createdAt: string; messageCount: number; mediaCount: number } & WrappedKey

export function packManifest(header: BackupHeader, sealedPayload: Uint8Array): Uint8Array {
  return concat(concat(MAGIC, decodeUTF8(JSON.stringify(header) + '\n')), sealedPayload)
}
export function unpackManifest(bytes: Uint8Array): { header: BackupHeader; sealedPayload: Uint8Array } | null {
  if (bytes.length < MAGIC.length) return null
  for (let i = 0; i < MAGIC.length; i++) if (bytes[i] !== MAGIC[i]) return null
  let j = MAGIC.length
  while (j < bytes.length && bytes[j] !== 10) j++
  if (j >= bytes.length) return null
  try {
    const header = JSON.parse(encodeUTF8(bytes.slice(MAGIC.length, j))) as BackupHeader
    if (header.v !== 1) return null
    return { header, sealedPayload: bytes.slice(j + 1) }
  } catch { return null }
}

export const utf8 = { encode: decodeUTF8, decode: encodeUTF8 }

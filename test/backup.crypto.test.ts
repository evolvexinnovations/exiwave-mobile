// M-05 regression: backup key KDF. Run standalone with `npx tsx test/backup.crypto.test.ts`.
// Imports the pure backupKdf module (not crypto.ts), which pulls in expo-crypto/react-native and
// can't be transformed outside an RN/Metro or Jest+RN-preset environment.
import assert from 'node:assert'
import {
  randomKey, wrapKey, unwrapKey, deriveKeyPbkdf2, deriveKeyScrypt, seal,
  SCRYPT_N, SCRYPT_R, SCRYPT_P, KDF_ITERATIONS, randomSalt,
} from '../src/features/backup/backupKdf'
import { encodeBase64 } from 'tweetnacl-util'

function main() {
  // New backups use scrypt.
  const key = randomKey()
  const wrapped = wrapKey(key, 'correct horse battery staple')
  assert.strictEqual(wrapped.kdf, 'scrypt')
  const opened = unwrapKey('correct horse battery staple', wrapped)
  assert.ok(opened && Buffer.from(opened).equals(Buffer.from(key)), 'scrypt-wrapped key must unwrap with the right password')
  const wrongPwd = unwrapKey('wrong password', wrapped)
  assert.strictEqual(wrongPwd, null, 'wrong password must not unwrap')
  console.log('ok: new backups wrap/unwrap with scrypt')

  // Old-format (pre-fix) backups, which never recorded `kdf`, must still open.
  const salt = randomSalt()
  const oldKek = deriveKeyPbkdf2('legacy password', salt, KDF_ITERATIONS)
  const legacyWrapped = {
    salt: encodeBase64(salt),
    iterations: KDF_ITERATIONS,
    wrappedKey: encodeBase64(seal(oldKek, key)),
  }
  const legacyOpened = unwrapKey('legacy password', legacyWrapped)
  assert.ok(legacyOpened && Buffer.from(legacyOpened).equals(Buffer.from(key)), 'pre-fix (pbkdf2, no kdf field) backups must still restore')
  const legacyWrongPwd = unwrapKey('not it', legacyWrapped)
  assert.strictEqual(legacyWrongPwd, null, 'wrong password must not unwrap a legacy backup either')
  console.log('ok: pre-fix backups (no kdf field) still restore, and still reject a wrong password')

  // Timing: scrypt should visibly cost real work (vs. the old KDF being near-instant per guess).
  const t0 = Date.now()
  deriveKeyScrypt('timing check', randomSalt(), SCRYPT_N, SCRYPT_R, SCRYPT_P)
  const ms = Date.now() - t0
  assert.ok(ms > 0, 'scrypt derivation should take measurable time')
  console.log(`ok: scrypt derivation took ${ms}ms on this machine (N=${SCRYPT_N}, r=${SCRYPT_R}, p=${SCRYPT_P}); tune on a real mid-range phone before release`)

  console.log('ALL BACKUP KDF TESTS PASSED')
}

main()

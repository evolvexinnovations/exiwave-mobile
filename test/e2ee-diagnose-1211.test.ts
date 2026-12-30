import './setup'
import assert from 'node:assert'
import { generateIdentity, generateSignedPrekey, generateOneTimePrekeys, serializeIdentityKey, serializeSignedPrekey, serializeOneTimePrekey,
  parseBundle, sealFor, openFrom, diagnoseOpen, type ReceiverKeys } from '../src/core/crypto/e2ee'
import { encodeBase64 } from 'tweetnacl-util'

// 11 Dec: why a message couldn't be opened (the code on "Waiting for this message").
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const sender = generateIdentity()
const mkDevice = () => {
  const id = generateIdentity(); const spk = generateSignedPrekey(id); const otks = generateOneTimePrekeys(3)
  const keys: ReceiverKeys = { ikBoxSecret: id.box.secretKey, spkSecret: spk.keyPair.secretKey,
    otkSecretById: (k) => otks.find((o) => o.id === k)?.keyPair.secretKey ?? null }
  const bundle = (withOtk: boolean) => parseBundle({ deviceId: 'd', identityKey: serializeIdentityKey(id), signedPrekey: serializeSignedPrekey(spk),
    oneTimePrekey: withOtk ? serializeOneTimePrekey(otks[0]) : null, keyVersion: 1 })
  return { keys, bundle, otks }
}
const me = mkDevice(), other = mkDevice()

const good = sealFor(sender, me.bundle(true), 'hi')
assert.equal(openFrom(me.keys, good)?.plaintext, 'hi')
ok('a copy sealed for this device opens')
assert.equal(diagnoseOpen(me.keys, encodeBase64(new TextEncoder().encode('e2ee'))), 'E1')
ok('E1: no copy for this device (only the shared marker arrived)')
const lostOtk: ReceiverKeys = { ...me.keys, otkSecretById: () => null }
assert.equal(openFrom(lostOtk, good), null)
assert.equal(diagnoseOpen(lostOtk, good), 'E2')
ok('E2: sealed with a one-time key this install does not have')
const forOther = sealFor(sender, other.bundle(false), 'hi')
assert.equal(openFrom(me.keys, forOther), null)
assert.equal(diagnoseOpen(me.keys, forOther), 'E3')
ok('E3: sealed to keys this install does not have')
console.log(`e2ee-diagnose-1211: ${n} checks passed`)

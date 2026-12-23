import './setup'
import assert from 'node:assert'
import * as E from '../src/core/crypto/e2ee'

function bobKeys(bobId: E.IdentityKeys, spk: E.SignedPrekey, otks: E.OneTimePrekey[]): E.ReceiverKeys {
  return {
    ikBoxSecret: bobId.box.secretKey,
    spkSecret: spk.keyPair.secretKey,
    otkSecretById: (id) => otks.find((o) => o.id === id)?.keyPair.secretKey ?? null
  }
}

let passed = 0
function ok(name: string) { passed++; console.log('  ✓', name) }

// --- setup: Bob publishes a bundle, the server hands Alice the strings back ---
const bob = E.generateIdentity()
const bobSpk = E.generateSignedPrekey(bob)
const bobOtks = E.generateOneTimePrekeys(3)
const identityKey = E.serializeIdentityKey(bob)
const signedPrekey = E.serializeSignedPrekey(bobSpk)
const otk0 = E.serializeOneTimePrekey(bobOtks[0])

const alice = E.generateIdentity()

// 1. round-trip with a one-time prekey
{
  const bundle = E.parseBundle({ deviceId: 'bob', identityKey, signedPrekey, oneTimePrekey: otk0, keyVersion: 1 })
  const sealed = E.sealFor(alice, bundle, 'hello bob 🔒 123')
  const opened = E.openFrom(bobKeys(bob, bobSpk, bobOtks), sealed)
  assert.strictEqual(opened, 'hello bob 🔒 123')
  ok('round-trip with one-time prekey (incl. unicode)')
}

// 2. round-trip WITHOUT a one-time prekey (server ran out)
{
  const bundle = E.parseBundle({ deviceId: 'bob', identityKey, signedPrekey, oneTimePrekey: null, keyVersion: 1 })
  const sealed = E.sealFor(alice, bundle, 'no otk path')
  const opened = E.openFrom(bobKeys(bob, bobSpk, bobOtks), sealed)
  assert.strictEqual(opened, 'no otk path')
  ok('round-trip without one-time prekey')
}

// 3. each message uses a fresh ephemeral → two seals of the same text differ
{
  const bundle = E.parseBundle({ deviceId: 'bob', identityKey, signedPrekey, oneTimePrekey: otk0, keyVersion: 1 })
  const a = E.sealFor(alice, bundle, 'same text')
  const b = E.sealFor(alice, bundle, 'same text')
  assert.notStrictEqual(a, b)
  assert.strictEqual(E.openFrom(bobKeys(bob, bobSpk, bobOtks), a), 'same text')
  assert.strictEqual(E.openFrom(bobKeys(bob, bobSpk, bobOtks), b), 'same text')
  ok('fresh ephemeral per message (ciphertexts differ, both decrypt)')
}

// 4. tampered ciphertext fails to open (Poly1305 auth)
{
  const bundle = E.parseBundle({ deviceId: 'bob', identityKey, signedPrekey, oneTimePrekey: otk0, keyVersion: 1 })
  const sealed = E.sealFor(alice, bundle, 'authentic')
  const raw = Buffer.from(sealed, 'base64').toString('utf8')
  const obj = JSON.parse(raw)
  const cBytes = Buffer.from(obj.c, 'base64'); cBytes[0] ^= 0x01
  obj.c = cBytes.toString('base64')
  const tampered = Buffer.from(JSON.stringify(obj), 'utf8').toString('base64')
  assert.strictEqual(E.openFrom(bobKeys(bob, bobSpk, bobOtks), tampered), null)
  ok('tampered ciphertext rejected')
}

// 5. a different recipient (Carol) cannot open a message sealed for Bob
{
  const carol = E.generateIdentity()
  const carolSpk = E.generateSignedPrekey(carol)
  const bundle = E.parseBundle({ deviceId: 'bob', identityKey, signedPrekey, oneTimePrekey: otk0, keyVersion: 1 })
  const sealed = E.sealFor(alice, bundle, 'for bob only')
  const carolKeys = bobKeys(carol, carolSpk, [])
  assert.strictEqual(E.openFrom(carolKeys, sealed), null)
  ok('wrong recipient cannot decrypt')
}

// 6. a forged signed prekey (not signed by Bob's identity) is rejected by the sender
{
  const attacker = E.generateIdentity()
  const forgedSpk = E.generateSignedPrekey(attacker) // signed by attacker, not Bob
  const forged = `${identityKey}` // Bob's real identity...
  const bundle = E.parseBundle({ deviceId: 'bob', identityKey: forged, signedPrekey: E.serializeSignedPrekey(forgedSpk), oneTimePrekey: null, keyVersion: 1 })
  let threw = false
  try { E.sealFor(alice, bundle, 'mitm?') } catch { threw = true }
  assert.strictEqual(threw, true)
  ok('signed-prekey not signed by the claimed identity is rejected')
}

console.log(`\nAll ${passed} E2EE crypto tests passed.`)

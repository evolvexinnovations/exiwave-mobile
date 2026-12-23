// M-02 regression: openFrom must expose the header's claimed sender identity key, and
// checkSenderIdentity must flag a message whose header 'ik' doesn't match any key pinned for the
// claimed sender — while leaving an unverifiable (never-pinned) sender alone, per TOFU.
// Run standalone with `npx tsx test/senderIdentity.test.ts`.
import assert from 'node:assert'
import {
  generateIdentity, generateSignedPrekey, generateOneTimePrekeys,
  serializeIdentityKey, senderSession, receiverSession, openFrom, sealFor,
  type PublicBundle, type ReceiverKeys,
} from '../src/core/crypto/e2ee'
import { checkSenderIdentity } from '../src/features/chat/keyWatch'

function bundleOf(identity: ReturnType<typeof generateIdentity>, deviceId: string): { bundle: PublicBundle; keys: ReceiverKeys } {
  const spk = generateSignedPrekey(identity)
  const [otk] = generateOneTimePrekeys(1)
  const bundle: PublicBundle = {
    deviceId, ikBox: identity.box.publicKey, ikSign: identity.sign.publicKey,
    spkPub: spk.keyPair.publicKey, spkSig: spk.signature, keyVersion: 1,
    otkId: otk.id, otkPub: otk.keyPair.publicKey,
  }
  const keys: ReceiverKeys = {
    ikBoxSecret: identity.box.secretKey, spkSecret: spk.keyPair.secretKey,
    otkSecretById: (id) => (id === otk.id ? otk.keyPair.secretKey : null),
  }
  return { bundle, keys }
}

function main() {
  const alice = generateIdentity()   // the real, pinned sender
  const mallory = generateIdentity() // an attacker's key, used to seal a message that CLAIMS to be from Alice
  const me = generateIdentity()
  const { bundle: myBundle, keys: myReceiverKeys } = bundleOf(me, 'my-device')

  // Genuine message from Alice: sealed with Alice's real identity.
  const genuineSealed = sealFor(alice, myBundle, JSON.stringify({ text: 'hi, this is really alice' }))
  const openedGenuine = openFrom(myReceiverKeys, genuineSealed)
  assert.ok(openedGenuine, 'genuine message must decrypt')
  assert.strictEqual(openedGenuine!.senderIk, Buffer.from(alice.box.publicKey).toString('base64'))
  console.log('ok: openFrom exposes the header\'s claimed sender identity key')

  const pinnedForAlice = { 'alice-device-1': serializeIdentityKey(alice) }

  // Case 1: we've never pinned anything for "alice" (TOFU) -> accept, nothing to compare against.
  assert.strictEqual(checkSenderIdentity(undefined, openedGenuine!.senderIk), 'unknown')
  console.log('ok: unpinned sender is "unknown" (TOFU accepts first contact)')

  // Case 2: we HAVE pinned Alice's real key, and the header matches it -> accept.
  assert.strictEqual(checkSenderIdentity(pinnedForAlice, openedGenuine!.senderIk), 'match')
  console.log('ok: header ik matching the pinned key is "match"')

  // Case 3: a forged message — sealed with Mallory's key, but (as the exploit scenario describes) the
  // SERVER attributes it to Alice's userId. We already have Alice's real key pinned, so this must be
  // flagged as a mismatch even though it decrypts perfectly fine (it's cryptographically valid — just
  // not from the identity we have pinned for the claimed sender).
  const forgedSealed = sealFor(mallory, myBundle, JSON.stringify({ text: 'forged — pretend this is alice' }))
  const openedForged = openFrom(myReceiverKeys, forgedSealed)
  assert.ok(openedForged, 'a message sealed with any valid identity still decrypts (the ciphertext itself is fine)')
  assert.strictEqual(checkSenderIdentity(pinnedForAlice, openedForged!.senderIk), 'mismatch')
  console.log('ok: a message decrypting fine but carrying a different identity than the one pinned for the claimed sender is "mismatch"')

  console.log('ALL SENDER-IDENTITY TESTS PASSED')
}

main()
// e2ee.ts transitively imports the app's i18n module, which (pre-existing, unrelated to this fix)
// schedules an async AsyncStorage write via zustand persist that throws under plain Node once the
// event loop would otherwise go idle. Exit explicitly once our assertions are done so that harmless,
// unrelated throw never turns this test's own pass into a nonzero exit code.
process.exit(0)

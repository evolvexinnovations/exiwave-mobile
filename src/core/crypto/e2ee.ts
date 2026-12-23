import nacl from 'tweetnacl'
import { encodeBase64, decodeBase64, decodeUTF8, encodeUTF8 } from 'tweetnacl-util'
import { tNow } from '../i18n'
import { UserFacingError } from '../../shared/errors'

/**
 * End-to-end encryption primitives (X3DH key agreement + XSalsa20-Poly1305 message encryption),
 * built only on TweetNaCl's audited Curve25519 / Ed25519 / secretbox. This module is pure and has
 * NO React-Native/Expo imports so it can be unit-tested under Node; the RN layer injects a PRNG and
 * handles key storage.
 *
 * Properties: messages are encrypted per recipient device to a key derived from X3DH, so the server
 * only ever relays opaque ciphertext. Each message uses a fresh ephemeral key (per-message sender
 * forward secrecy). NOT yet provided: a Double Ratchet (full forward secrecy / break-in recovery)
 * and safety-number verification (defence against a hostile key server) — both are follow-ups and
 * must not be claimed to users until implemented. Identity is pinned trust-on-first-use by the caller.
 */

export interface KeyPair { publicKey: Uint8Array; secretKey: Uint8Array }
export interface IdentityKeys { box: KeyPair; sign: KeyPair }          // box = X25519 (DH), sign = Ed25519 (prekey signatures)
export interface SignedPrekey { keyPair: KeyPair; signature: Uint8Array }
export interface OneTimePrekey { id: string; keyPair: KeyPair }

/** Public half of a device, as fetched from the server and parsed from its string fields. */
export interface PublicBundle {
  deviceId: string
  ikBox: Uint8Array
  ikSign: Uint8Array
  spkPub: Uint8Array
  spkSig: Uint8Array
  keyVersion: number
  otkId: string | null
  otkPub: Uint8Array | null
}

/** Header that travels with each ciphertext so the recipient can re-derive the session. */
export interface MsgHeader { v: 1; ik: string; ek: string; otk: string | null; kv: number }

// ---- generation ----

export function generateIdentity(): IdentityKeys {
  return { box: nacl.box.keyPair(), sign: nacl.sign.keyPair() }
}

export function generateSignedPrekey(identity: IdentityKeys): SignedPrekey {
  const keyPair = nacl.box.keyPair()
  const signature = nacl.sign.detached(keyPair.publicKey, identity.sign.secretKey)
  return { keyPair, signature }
}

export function generateOneTimePrekeys(count: number): OneTimePrekey[] {
  const out: OneTimePrekey[] = []
  for (let i = 0; i < count; i++) out.push({ id: encodeBase64(nacl.randomBytes(9)), keyPair: nacl.box.keyPair() })
  return out
}

// ---- wire serialization (matches the backend's identityKey / signedPrekey / oneTimePrekeys fields) ----

export function serializeIdentityKey(id: IdentityKeys): string {
  return `${encodeBase64(id.box.publicKey)}.${encodeBase64(id.sign.publicKey)}`
}
export function serializeSignedPrekey(spk: SignedPrekey): string {
  return `${encodeBase64(spk.keyPair.publicKey)}.${encodeBase64(spk.signature)}`
}
export function serializeOneTimePrekey(otk: OneTimePrekey): string {
  return `${otk.id}.${encodeBase64(otk.keyPair.publicKey)}`
}

/**
 * A human-verifiable "safety number" for a conversation: a stable 60-digit fingerprint derived from
 * both parties' identity public keys. Both sides compute the SAME number (the inputs are sorted), so
 * if the digits match when read aloud or scanned, no man-in-the-middle has swapped a key. Mirrors the
 * idea behind Signal's safety numbers (not byte-compatible with it).
 */
export function safetyNumber(myBoxPub: Uint8Array, theirBoxPub: Uint8Array): string {
  const [x, y] = [encodeBase64(myBoxPub), encodeBase64(theirBoxPub)].sort()
  const data = new Uint8Array([...decodeBase64(x), ...decodeBase64(y)])
  const h = nacl.hash(data) // SHA-512
  let digits = ''
  for (let i = 0; i < 30; i++) digits += String(h[i] % 100).padStart(2, '0') // 60 digits
  return digits.match(/.{1,5}/g)!.join(' ')
}

/** Parse a server KeyBundle (deviceId + the three string fields) into usable public keys. */
export function parseBundle(b: { deviceId: string; identityKey: string; signedPrekey: string; oneTimePrekey: string | null; keyVersion: number }): PublicBundle {
  const [ikBox, ikSign] = b.identityKey.split('.')
  const [spkPub, spkSig] = b.signedPrekey.split('.')
  let otkId: string | null = null
  let otkPub: Uint8Array | null = null
  if (b.oneTimePrekey) {
    const dot = b.oneTimePrekey.indexOf('.')
    otkId = b.oneTimePrekey.slice(0, dot)
    otkPub = decodeBase64(b.oneTimePrekey.slice(dot + 1))
  }
  return { deviceId: b.deviceId, ikBox: decodeBase64(ikBox), ikSign: decodeBase64(ikSign), spkPub: decodeBase64(spkPub), spkSig: decodeBase64(spkSig), keyVersion: b.keyVersion, otkId, otkPub }
}

// ---- X3DH ----

const KDF_PREFIX = new Uint8Array(32).fill(0xff) // domain separation, per the X3DH spec for X25519

function kdf(dhs: Uint8Array[]): Uint8Array {
  let len = KDF_PREFIX.length
  for (const d of dhs) len += d.length
  const buf = new Uint8Array(len)
  buf.set(KDF_PREFIX, 0)
  let o = KDF_PREFIX.length
  for (const d of dhs) { buf.set(d, o); o += d.length }
  return nacl.hash(buf).slice(0, nacl.secretbox.keyLength) // SHA-512 → 32-byte key
}

/** Sender side: agree a fresh session with a recipient device bundle. */
export function senderSession(myIdentity: IdentityKeys, bundle: PublicBundle): { sessionKey: Uint8Array; header: MsgHeader } {
  if (!nacl.sign.detached.verify(bundle.spkPub, bundle.spkSig, bundle.ikSign)) {
    throw new UserFacingError(tNow('secure.prekeyFailed'))
  }
  const eph = nacl.box.keyPair()
  const dhs = [
    nacl.scalarMult(myIdentity.box.secretKey, bundle.spkPub), // DH1  IK_A · SPK_B
    nacl.scalarMult(eph.secretKey, bundle.ikBox),             // DH2  EK_A · IK_B
    nacl.scalarMult(eph.secretKey, bundle.spkPub)             // DH3  EK_A · SPK_B
  ]
  if (bundle.otkPub) dhs.push(nacl.scalarMult(eph.secretKey, bundle.otkPub)) // DH4  EK_A · OPK_B
  return {
    sessionKey: kdf(dhs),
    header: { v: 1, ik: encodeBase64(myIdentity.box.publicKey), ek: encodeBase64(eph.publicKey), otk: bundle.otkId, kv: bundle.keyVersion }
  }
}

/** My private keys needed to answer an incoming X3DH header. */
export interface ReceiverKeys {
  ikBoxSecret: Uint8Array
  spkSecret: Uint8Array
  otkSecretById: (id: string) => Uint8Array | null
}

/** Recipient side: re-derive the same session from the header and my private keys. */
export function receiverSession(keys: ReceiverKeys, header: MsgHeader): Uint8Array {
  const ikA = decodeBase64(header.ik)
  const ekA = decodeBase64(header.ek)
  const dhs = [
    nacl.scalarMult(keys.spkSecret, ikA),    // DH1  SPK_B · IK_A
    nacl.scalarMult(keys.ikBoxSecret, ekA),  // DH2  IK_B · EK_A
    nacl.scalarMult(keys.spkSecret, ekA)     // DH3  SPK_B · EK_A
  ]
  if (header.otk) {
    const otkSec = keys.otkSecretById(header.otk)
    if (otkSec) dhs.push(nacl.scalarMult(otkSec, ekA)) // DH4  OPK_B · EK_A
  }
  return kdf(dhs)
}

// ---- message encryption ----

export function encrypt(sessionKey: Uint8Array, plaintext: string): { n: string; c: string } {
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength)
  const ct = nacl.secretbox(decodeUTF8(plaintext), nonce, sessionKey)
  return { n: encodeBase64(nonce), c: encodeBase64(ct) }
}

export function decrypt(sessionKey: Uint8Array, n: string, c: string): string | null {
  const msg = nacl.secretbox.open(decodeBase64(c), decodeBase64(n), sessionKey)
  return msg ? encodeUTF8(msg) : null
}

/** One self-contained per-device ciphertext string: header + nonce + ciphertext, base64(JSON). */
export function sealFor(myIdentity: IdentityKeys, bundle: PublicBundle, plaintext: string): string {
  const { sessionKey, header } = senderSession(myIdentity, bundle)
  const { n, c } = encrypt(sessionKey, plaintext)
  return encodeBase64(decodeUTF8(JSON.stringify({ ...header, n, c })))
}

/** What opening a sealed ciphertext yields: the plaintext, plus the identity key (base64, X25519
 *  public half) the header actually claimed as sender — `senderIk` — so the caller can check it
 *  against whatever identity it has pinned for the claimed sender (M-02 fix; see messageStore.ts /
 *  store.ts's use of this). This module stays transport/storage-agnostic, so it exposes the datum
 *  rather than doing the pinning check itself. */
export interface OpenResult { plaintext: string; senderIk: string }

/** Open a sealed per-device ciphertext with my private keys. Returns null on any failure. */
export function openFrom(keys: ReceiverKeys, sealed: string): OpenResult | null {
  try {
    const obj = JSON.parse(encodeUTF8(decodeBase64(sealed))) as MsgHeader & { n: string; c: string }
    if (obj.v !== 1) return null
    const sessionKey = receiverSession(keys, obj)
    const plaintext = decrypt(sessionKey, obj.n, obj.c)
    return plaintext === null ? null : { plaintext, senderIk: obj.ik }
  } catch {
    return null
  }
}

/**
 * 11 Dec diagnostics (owner: "when I send messages quickly, a few are not displayed"). Why a copy that reached
 * this device can't be opened - a short code shown on the "Waiting for this message" bubble, so a report can
 * say which case it is. Never includes key material or content.
 *   E1 - no copy for THIS device: the sender didn't encrypt for it (their list of my devices was out of date)
 *   E2 - sealed with one of my one-time keys that this install doesn't have (keys published by an earlier install)
 *   E3 - sealed to keys this install doesn't have (identity / signed prekey from an earlier install or another device)
 */
export function diagnoseOpen(keys: ReceiverKeys, sealed: string): 'E1' | 'E2' | 'E3' {
  let obj: (MsgHeader & { n?: string; c?: string }) | null = null
  try { obj = JSON.parse(encodeUTF8(decodeBase64(sealed))) as MsgHeader & { n?: string; c?: string } } catch { obj = null }
  if (!obj || obj.v !== 1 || !obj.n || !obj.c) return 'E1'
  if (obj.otk && !keys.otkSecretById(obj.otk)) return 'E2'
  return 'E3'
}

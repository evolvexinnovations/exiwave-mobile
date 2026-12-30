import * as SecureStore from 'expo-secure-store'
import * as Crypto from 'expo-crypto'
import nacl from 'tweetnacl'
import { encodeBase64, decodeBase64 } from 'tweetnacl-util'
import {
  generateIdentity, generateSignedPrekey, generateOneTimePrekeys,
  serializeOneTimePrekey,
  type IdentityKeys, type ReceiverKeys
} from './e2ee'
import { devicesApi } from '../../modules/devices'
import { tNow } from '../i18n'

/**
 * Device key store for E2E encryption. Generates the identity key, signed prekey and a batch of
 * one-time prekeys on first run, keeps the SECRET halves in the OS keychain (expo-secure-store), and
 * publishes only the PUBLIC halves to the server. TweetNaCl needs a CSPRNG; we wire Expo's.
 */
nacl.setPRNG((out, n) => { out.set(Crypto.getRandomBytes(n)) })

const OTK_COUNT = 10
const opts: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }
const storageKey = (userId: string) => `e2ee_v1_${userId.replace(/[^A-Za-z0-9]/g, '')}`

interface StoredKeys {
  ik: { boxPk: string; boxSk: string; signPk: string; signSk: string }
  spk: { pk: string; sk: string; sig: string }
  otks: Record<string, string> // id -> secret (base64)
  otkPubs?: string[]           // serialized public one-time prekeys ("id.pubB64"), for re-publishing
  published?: boolean          // legacy flag (pre device-aware publishing)
  publishedDeviceId?: string   // the server device row our bundle was last published to
}

// Last publish failure, surfaced by the Encryption screen so a silent failure is never invisible.
let lastPublishError: string | null = null
export function getLastPublishError(): string | null { return lastPublishError }

const b = (u: Uint8Array) => encodeBase64(u)

function serialize(id: IdentityKeys, spk: ReturnType<typeof generateSignedPrekey>, otks: ReturnType<typeof generateOneTimePrekeys>): StoredKeys {
  return {
    ik: { boxPk: b(id.box.publicKey), boxSk: b(id.box.secretKey), signPk: b(id.sign.publicKey), signSk: b(id.sign.secretKey) },
    spk: { pk: b(spk.keyPair.publicKey), sk: b(spk.keyPair.secretKey), sig: b(spk.signature) },
    otks: Object.fromEntries(otks.map((o) => [o.id, b(o.keyPair.secretKey)])),
    otkPubs: otks.map(serializeOneTimePrekey),
    published: false
  }
}

async function load(userId: string): Promise<StoredKeys | null> {
  try { return await loadStrict(userId) } catch { return null }
}

/**
 * 11 Dec: like load(), but a READ FAILURE throws instead of looking like "no keys yet". Secure storage can be
 * briefly unreadable at start-up / unlock; ensureKeys used to treat that as a first run and generate NEW keys over
 * the real ones - every message already sealed to the old keys (and every sender still holding the old bundle)
 * then became unreadable for good. Only a genuinely empty slot may start a fresh key set.
 */
async function loadStrict(userId: string): Promise<StoredKeys | null> {
  const raw = await SecureStore.getItemAsync(storageKey(userId), opts)
  return raw ? (JSON.parse(raw) as StoredKeys) : null
}

async function save(userId: string, s: StoredKeys): Promise<void> {
  await SecureStore.setItemAsync(storageKey(userId), JSON.stringify(s), opts)
}

/**
 * Idempotent and self-healing: generate this device's keys on first run, then make sure the server
 * has our PUBLIC bundle for the CURRENT device.
 *
 * Keys are published per server DEVICE, and every sign-in creates a new device row with no keys. So
 * the "already published" check is bound to the device id, not just the user: after a logout/login
 * (or re-registration) the new device row would otherwise stay keyless — senders would find nothing
 * to encrypt to and this account could send but never receive.
 */
// 11 Dec: one key setup at a time. Two overlapping first runs (start-up + an unreadable-message retry) could each
// generate a key set, and the second to save would silently replace the one the first had already published.
let keysChain: Promise<unknown> = Promise.resolve()
export function ensureKeys(userId: string, deviceId?: string | null, opts?: { force?: boolean }): Promise<void> {
  const run = keysChain.then(() => ensureKeysNow(userId, deviceId, opts))
  keysChain = run.catch(() => {})
  return run
}

async function ensureKeysNow(userId: string, deviceId?: string | null, opts?: { force?: boolean }): Promise<void> {
  // A read error aborts (the caller retries later); it must never be mistaken for "no keys" - see loadStrict.
  let stored = await loadStrict(userId)
  if (!stored) {
    const id = generateIdentity()
    const spk = generateSignedPrekey(id)
    const otks = generateOneTimePrekeys(OTK_COUNT)
    stored = serialize(id, spk, otks)
    await save(userId, stored)
  }
  const current = deviceId ?? null
  // Already published for this exact device → nothing to do. (Without a known device id we can't be
  // sure, so we publish; the PUT is idempotent.)
  if (!opts?.force && current && stored.publishedDeviceId === current) return
  // Identity + signed prekey are reconstructable from the stored halves; one-time prekeys come from
  // otkPubs when present (older installs may lack them — one-time prekeys are optional in X3DH).
  try {
    await devicesApi.publishKeys({
      identityKey: `${stored.ik.boxPk}.${stored.ik.signPk}`,
      signedPrekey: `${stored.spk.pk}.${stored.spk.sig}`,
      oneTimePrekeys: stored.otkPubs ?? []
    })
    await save(userId, { ...stored, published: true, publishedDeviceId: current ?? stored.publishedDeviceId })
    lastPublishError = null
  } catch (e) {
    // Don't hide this: it's the single most likely reason an account can't receive messages.
    lastPublishError = e instanceof Error && e.message ? e.message : tNow('secure.keyPublishFailed')
  }
}

export async function getIdentity(userId: string): Promise<IdentityKeys | null> {
  const s = await load(userId)
  if (!s) return null
  return {
    box: { publicKey: decodeBase64(s.ik.boxPk), secretKey: decodeBase64(s.ik.boxSk) },
    sign: { publicKey: decodeBase64(s.ik.signPk), secretKey: decodeBase64(s.ik.signSk) }
  }
}

export async function getReceiverKeys(userId: string): Promise<ReceiverKeys | null> {
  const s = await load(userId)
  if (!s) return null
  return {
    ikBoxSecret: decodeBase64(s.ik.boxSk),
    spkSecret: decodeBase64(s.spk.sk),
    otkSecretById: (id) => (s.otks[id] ? decodeBase64(s.otks[id]) : null)
  }
}

/** Remove this account's keys (sign-out). The server bundle is dropped when the device is revoked. */
export async function clearKeys(userId: string): Promise<void> {
  try { await SecureStore.deleteItemAsync(storageKey(userId), opts) } catch { /* ignore */ }
}

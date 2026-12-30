import { encodeBase64, decodeUTF8 } from 'tweetnacl-util'
import { messagingApi } from '../../modules/messaging'
import { getIdentity } from '../../core/crypto/keystore'
import { parseBundle, sealFor } from '../../core/crypto/e2ee'
import { useAuthStore } from '../../core/auth/authStore'
import { tNow } from '../../core/i18n'
import { useKeyWatch } from './keyWatch'
import { UserFacingError } from '../../shared/errors'
import { rememberReseal } from './sealRegistry'

/**
 * Builds the per-recipient-device ciphertext map for a message. The plaintext is encrypted once per
 * device to a key agreed via X3DH, so the server only relays opaque bytes. The `ciphertext` field
 * the API still requires is a non-secret marker — real content rides in `deviceCiphertexts`.
 */
export const E2EE_MARKER = encodeBase64(decodeUTF8('e2ee'))

type RawDevice = { deviceId: string; identityKey: string; signedPrekey: string; oneTimePrekey: string | null; keyVersion: number }

// Short-lived cache of fetched bundles so a burst of messages to one person isn't a fetch each.
// Kept short so a recipient who (re)published keys — e.g. after reinstalling — is picked up quickly
// instead of being encrypted to stale device keys they can no longer decrypt.
const cache = new Map<string, { at: number; devices: RawDevice[] }>()
const TTL = 60_000

function remember(userId: string, devices: RawDevice[]): RawDevice[] {
  cache.set(userId, { at: Date.now(), devices })
  // Remember the keys; a changed key shows "security code changed" in the chat (not for my own devices).
  if (userId !== useAuthStore.getState().userId) { try { useKeyWatch.getState().observe(userId, devices) } catch { /* never block a send */ } }
  return devices
}
const fresh = (userId: string) => { const c = cache.get(userId); return !!c && c.devices.length > 0 && Date.now() - c.at < TTL }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** Refused for good (not allowed / not found / bad request): no point trying again. Anything else may be passing. */
const permanent = (e: unknown) => { const st = (e as { status?: number | null })?.status; return st === 400 || st === 401 || st === 403 || st === 404 }

async function devicesFor(userId: string): Promise<RawDevice[]> {
  // Never serve an empty list from cache: if we once saw no devices, re-check so a recipient who has
  // since set up ExiWave becomes reachable without waiting out the TTL.
  if (fresh(userId)) return cache.get(userId)!.devices
  // 13 Dec: a passing failure (rate limit, network blip) is tried again once instead of quietly leaving this person
  // out of the message - which is what produced "Waiting for this message (E1)" in groups.
  try { return remember(userId, (await messagingApi.keys(userId)).devices) }
  catch (e) {
    if (permanent(e)) throw e
    await sleep(1200)
    return remember(userId, (await messagingApi.keys(userId)).devices)
  }
}

/**
 * 13 Dec (owner: "in groups some messages don't decrypt, some don't show at all for a few members"). A group message
 * used to fetch every member's keys one request at a time, every minute; the server allowed 120 per 10 minutes, so
 * an active group ran out and members were skipped. Now everyone not in the cache comes in ONE request. An older
 * server without this endpoint falls back to one request per person (devicesFor).
 */
let manySupported = true
async function prefetch(userIds: string[]): Promise<void> {
  if (!manySupported) return
  const need = [...new Set(userIds.filter((u) => u && !fresh(u)))]
  if (need.length < 2) return // one person: the single fetch is as cheap
  for (let i = 0; i < need.length; i += 500) {
    const part = need.slice(i, i + 500)
    try {
      const res = await messagingApi.keysMany(part)
      for (const u of res.users) remember(u.userId, u.devices)
    } catch (e) {
      const st = (e as { status?: number | null })?.status
      if (st === 404 || st === 405) { manySupported = false; return } // older server: per-person fetches
      // Anything else: devicesFor fetches the missing ones (with its own retry).
    }
  }
}

/** Does this user have at least one device with published keys we can encrypt to? */
export async function recipientHasDevices(userId: string): Promise<boolean> {
  try { return (await devicesFor(userId)).some((d) => d.identityKey && d.signedPrekey) }
  catch { return true } // on a network error, don't block the send — let it try
}

/** Drop a user's cached key bundle so the next seal fetches their current keys (e.g. just-published). */
export function forgetDevices(userId: string): void { cache.delete(userId) }

/**
 * 28 Dec: fetch someone's CURRENT device keys from the server now (ignoring the cache) and remember them - which records
 * a key change ("security code changed") the way WhatsApp does. Resolves false if they couldn't be fetched.
 */
export async function refreshKeys(userId: string): Promise<boolean> {
  cache.delete(userId)
  try { await devicesFor(userId); return true } catch { return false }
}

/** Encrypt `plaintext` to every published device of every user in `userIds`. */
export async function sealForUsers(userIds: string[], plaintext: string): Promise<Record<string, string>> {
  const out = await sealOnce(userIds, plaintext)
  // If the server says some devices were missed, the send re-encrypts with fresh keys (sealRegistry). The people it
  // names are added too: someone missing from this phone's member list (just joined) still gets the message.
  return rememberReseal(out, async (stale) => { for (const u of stale) forgetDevices(u); return sealOnce([...userIds, ...stale], plaintext) })
}

async function sealOnce(userIds: string[], plaintext: string): Promise<Record<string, string>> {
  const myId = useAuthStore.getState().userId
  if (!myId) throw new UserFacingError(tNow('secure.notSignedIn'))
  const identity = await getIdentity(myId)
  if (!identity) throw new UserFacingError(tNow('secure.keysNotReady'))

  const out: Record<string, string> = {}
  const seen = new Set<string>()
  await prefetch(userIds)
  for (const uid of userIds) {
    if (!uid || seen.has(uid)) continue
    seen.add(uid)
    let devices: RawDevice[]
    try { devices = await devicesFor(uid) } catch { continue }
    for (const d of devices) {
      if (!d.identityKey || !d.signedPrekey) continue // device hasn't published keys yet
      try { out[d.deviceId] = sealFor(identity, parseBundle(d), plaintext) } catch { /* skip undecryptable device */ }
    }
  }
  return out
}

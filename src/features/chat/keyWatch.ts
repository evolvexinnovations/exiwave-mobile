import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'

/**
 * "Security code changed" (WhatsApp's key-change notice).
 *
 * The first time we fetch someone's device keys we remember them (trust on first use). Later fetches
 * are compared: if a device we know now has a different identity key, or none of the keys we knew
 * are left (they reinstalled or someone swapped the keys), the chat shows a notice and any
 * "verified" mark is removed. A newly linked device alongside the known ones is not a change.
 */
export type DeviceKey = { deviceId: string; identityKey: string }
export type KeyVerdict = 'first' | 'same' | 'added' | 'changed'

export function compareKeys(known: Record<string, string> | undefined, fresh: DeviceKey[]): KeyVerdict {
  const live = fresh.filter((d) => d.identityKey)
  if (!known || Object.keys(known).length === 0) return live.length ? 'first' : 'same'
  if (live.length === 0) return 'same'
  for (const d of live) if (known[d.deviceId] && known[d.deviceId] !== d.identityKey) return 'changed'
  const knownKeys = new Set(Object.values(known))
  if (!live.some((d) => knownKeys.has(d.identityKey))) return 'changed'
  return live.some((d) => !known[d.deviceId]) ? 'added' : 'same'
}

/** Stable fingerprint of a user's current key set (order-independent). */
export function keySetFingerprint(fresh: DeviceKey[]): string {
  return fresh.filter((d) => d.identityKey).map((d) => d.identityKey).sort().join('|')
}

/**
 * M-02 fix: does a message's claimed sender identity key (`senderIk`, the X25519 box half only, as
 * carried in the message's X3DH header) match what we have pinned for that user's devices?
 *
 * `known[userId]` maps deviceId -> identityKey, where identityKey is `box.sign` (serializeIdentityKey's
 * format) — so we compare senderIk against the box half of each pinned device's identity key, not the
 * whole string. Returns:
 *   - 'unknown'   — we haven't pinned anything for this user yet (never sent them a message, never
 *                   opened their verify screen). TOFU: there's nothing to check against, so the caller
 *                   should accept the message normally, same as this app already does for any key it
 *                   sees for the first time.
 *   - 'match'     — senderIk belongs to (at least) one of this user's pinned devices.
 *   - 'mismatch'  — we DO have pinned devices for this user, and none of them has this identity key.
 *                   A server that controls message delivery could otherwise inject a message encrypted
 *                   with a key of its choosing and have it attributed to this sender; this is the case
 *                   that must not be shown as a genuine message from them.
 */
export function checkSenderIdentity(known: Record<string, string> | undefined, senderIk: string): 'unknown' | 'match' | 'mismatch' {
  if (!known || Object.keys(known).length === 0) return 'unknown'
  for (const identityKey of Object.values(known)) {
    const boxHalf = identityKey.split('.')[0]
    if (boxHalf === senderIk) return 'match'
  }
  return 'mismatch'
}

interface KeyWatchState {
  known: Record<string, Record<string, string>>
  changedAt: Record<string, number>
  verified: Record<string, string>
  observe: (userId: string, devices: DeviceKey[]) => KeyVerdict
  dismiss: (userId: string) => void
  markVerified: (userId: string, devices: DeviceKey[]) => void
  clearVerified: (userId: string) => void
}

export const useKeyWatch = create<KeyWatchState>()(
  persist(
    (set, get) => ({
      known: {},
      changedAt: {},
      verified: {},
      observe: (userId, devices) => {
        const verdict = compareKeys(get().known[userId], devices)
        if (verdict === 'same') return verdict
        const map: Record<string, string> = {}
        for (const d of devices) if (d.identityKey) map[d.deviceId] = d.identityKey
        set((s) => {
          const next: Partial<KeyWatchState> = { known: { ...s.known, [userId]: verdict === 'added' ? { ...s.known[userId], ...map } : map } }
          if (verdict === 'changed') {
            next.changedAt = { ...s.changedAt, [userId]: Date.now() }
            const v = { ...s.verified }; delete v[userId]; next.verified = v
          }
          return next
        })
        return verdict
      },
      dismiss: (userId) => set((s) => { const c = { ...s.changedAt }; delete c[userId]; return { changedAt: c } }),
      markVerified: (userId, devices) => set((s) => {
        const c = { ...s.changedAt }; delete c[userId]
        return { verified: { ...s.verified, [userId]: keySetFingerprint(devices) }, changedAt: c }
      }),
      clearVerified: (userId) => set((s) => { const v = { ...s.verified }; delete v[userId]; return { verified: v } })
    }),
    { name: 'exiwave-key-watch', storage: createJSONStorage(() => AsyncStorage) }
  )
)

export function useKeyChangedAt(userId: string | undefined | null): number | null {
  return useKeyWatch((s) => (userId ? s.changedAt[userId] ?? null : null))
}
export function useIsVerified(userId: string | undefined | null): boolean {
  return useKeyWatch((s) => !!userId && !!s.verified[userId])
}

/** What the verify QR carries: both people's safety number (same on both phones). */
export function verifyQrValue(safetyNumber: string): string {
  return `exiwave-verify:v1:${safetyNumber.replace(/\s+/g, '')}`
}
/** Does a scanned verify QR match our safety number? null = not an ExiWave verify code. */
export function verifyQrMatches(scanned: string, safetyNumber: string): boolean | null {
  if (!scanned.startsWith('exiwave-verify:v1:')) return null
  return scanned.slice('exiwave-verify:v1:'.length) === safetyNumber.replace(/\s+/g, '')
}

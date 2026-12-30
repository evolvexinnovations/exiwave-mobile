/**
 * 5 Dec (owner: "few messages are not displaying in web and mobile"). A message reaches a device only if it was
 * encrypted for that device. When this phone's key list for someone is out of date (they set up ExiWave Web a
 * minute ago, re-installed…) the server — asked with "X-Device-Check: 1" — refuses with STALE_DEVICES and names
 * whose devices were missed. The per-device ciphertext map built by sealForUsers remembers how to re-encrypt
 * itself with fresh keys, so the send can be repeated once at the one place every message goes through
 * (modules/messaging), without changing the 18 places that send. No imports here (no import cycles).
 */
export type Reseal = (staleUserIds: string[]) => Promise<Record<string, string>>
const registry = new WeakMap<object, Reseal>()

export function rememberReseal(map: Record<string, string>, reseal: Reseal): Record<string, string> {
  registry.set(map, reseal)
  return map
}
export function resealFor(map: unknown): Reseal | null {
  return map && typeof map === 'object' ? registry.get(map) ?? null : null
}

/** The user ids the server named in a STALE_DEVICES refusal (null = not such a refusal). */
export function staleUserIds(e: unknown): string[] | null {
  const err = e as { code?: string | null; details?: Record<string, string> } | null
  if (!err || err.code !== 'STALE_DEVICES') return null
  return (err.details?.userIds ?? '').split(',').map((s) => s.trim()).filter(Boolean)
}

/**
 * Send with the device check; on STALE_DEVICES re-encrypt with fresh keys and send once more without the check
 * (so a device whose keys can't be used never blocks the message). Sends without a remembered map go as before.
 */
export async function sendCheckingDevices<B extends { deviceCiphertexts?: Record<string, string> }, R>(
  body: B, post: (body: B, deviceCheck: boolean) => Promise<R>,
): Promise<R> {
  const reseal = resealFor(body.deviceCiphertexts)
  if (!reseal) return post(body, false)
  try {
    return await post(body, true)
  } catch (e) {
    const stale = staleUserIds(e)
    if (stale === null) throw e
    const fresh = await reseal(stale)
    return post({ ...body, deviceCiphertexts: fresh }, false)
  }
}

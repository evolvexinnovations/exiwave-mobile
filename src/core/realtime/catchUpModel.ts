// Pure (no React Native): when the phone should pull missed messages on its own (no pull-to-refresh).

/** Network came back: the last known state was "no network" and now it isn't. Unknown (null) is never a change. */
export function networkRegained(prevConnected: boolean | null | undefined, nowConnected: boolean | null | undefined): boolean {
  return prevConnected === false && nowConnected === true
}

/** Realtime frames that mean "something is waiting on the server for this device". */
export function frameNeedsCatchUp(type: string): boolean {
  return type === 'realtime.connected' || type === 'realtime.network-restored' || type.startsWith('message.')
}

/**
 * The `type` of a push, from whatever shape it arrived in: the foreground notification's content
 * data, or the background task payload (Android puts the data in `dataString` JSON, sometimes in `body`).
 */
export function pushTypeOf(payload: unknown): string | null {
  return pushFieldOf(payload, 'type')
}

/** One string field of a push's data (same shapes as pushTypeOf), e.g. `envelopeId`. */
export function pushFieldOf(payload: unknown, field: string): string | null {
  if (!payload || typeof payload !== 'object') return null
  const p = payload as Record<string, unknown>
  if (typeof p[field] === 'string') return p[field] as string
  for (const k of ['dataString', 'body']) {
    const s = p[k]
    if (typeof s !== 'string') continue
    try {
      const v = JSON.parse(s) as unknown
      if (v && typeof v === 'object' && typeof (v as Record<string, unknown>)[field] === 'string') return (v as Record<string, string>)[field]
    } catch { /* not JSON */ }
  }
  const nested = p.data
  if (nested && nested !== payload && typeof nested === 'object') return pushFieldOf(nested, field)
  return null
}

/**
 * The silent "wake up and fetch" push the server sends next to every chat-message push. It must never
 * show a banner of its own; it only makes the app sync, which tells the sender "delivered".
 */
export function isSilentWakeUp(type: string | null | undefined): boolean {
  return type === 'message.sync' || type === STATUS_LIKE_NAME
}

/** Silent companion of a status-like push: the phone names the liker from its own contacts (tester row 33). */
export const STATUS_LIKE_NAME = 'status.like.name'

/** A REMOTE message push (the server only pushes when this device's socket was down): time to sync. */
export function isRemoteMessagePush(trigger: unknown, data: unknown): boolean {
  const t = trigger && typeof trigger === 'object' ? (trigger as { type?: unknown }).type : null
  if (t !== 'push') return false // local notifications (raised by the app after a sync) have no push trigger
  const type = pushTypeOf(data)
  return !!type && type.startsWith('message.')
}

/**
 * Did the server also send a visible banner for this message? Then the background sync must not raise
 * a second one. A muted chat's wake-up (`shown` "0") had no banner: the app decides (e.g. an @mention).
 */
export function bannerAlreadyShown(type: string | null | undefined, shown: string | null | undefined): boolean {
  if (type === 'message.new') return true
  return isSilentWakeUp(type) && shown === '1'
}

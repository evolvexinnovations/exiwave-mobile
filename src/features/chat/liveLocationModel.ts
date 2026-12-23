import type { MessageBody } from '../../core/crypto/envelope'

/** Live location rules (pure, unit-tested). */
export const LIVE_DURATIONS_MIN = [15, 60, 480] as const
/** Send an update at most this often, and only when the phone moved this far (or a heartbeat is due). */
export const LIVE_MIN_INTERVAL_MS = 15_000
export const LIVE_MIN_MOVE_M = 15
export const LIVE_HEARTBEAT_MS = 120_000

type Loc = NonNullable<MessageBody['location']>
type Upd = NonNullable<MessageBody['liveloc']>

/** Apply a 'liveloc' control to a live location. Only newer updates (higher seq) count; stop is final. */
export function applyLiveUpdate(loc: Loc, u: Upd): Loc {
  if (!loc.live) return loc
  if (loc.live.stopped) return loc
  if (u.stopped) return { ...loc, live: { ...loc.live, stopped: true, updatedAt: u.at } }
  if ((loc.live.seq ?? 0) >= u.seq) return loc
  return { ...loc, lat: u.lat, lng: u.lng, accuracy: u.accuracy, label: undefined, live: { ...loc.live, seq: u.seq, updatedAt: u.at } }
}

export type LiveState = 'live' | 'ended'
export function liveState(loc: Loc | undefined, now: number): LiveState | null {
  if (!loc?.live) return null
  return loc.live.stopped || Date.parse(loc.live.until) <= now ? 'ended' : 'live'
}

/** Metres between two points (haversine). */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000, r = (d: number) => (d * Math.PI) / 180
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

/** Should a new fix be sent? (moved enough after the minimum interval, or the heartbeat is due) */
export function shouldSend(last: { lat: number; lng: number; at: number } | null, next: { lat: number; lng: number }, now: number): boolean {
  if (!last) return true
  const since = now - last.at
  if (since < LIVE_MIN_INTERVAL_MS) return false
  return since >= LIVE_HEARTBEAT_MS || distanceM(last, next) >= LIVE_MIN_MOVE_M
}

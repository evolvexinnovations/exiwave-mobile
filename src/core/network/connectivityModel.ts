/**
 * Pure rules for "is ExiWave online?" (TC-09, 30 Nov). No imports from the app, so it can be unit-tested
 * and loaded first without import cycles. The live store is in connectivity.ts.
 *
 * Three kinds of evidence, strongest first:
 *  1. Android says there is NO network at all (Wi-Fi off and data off, airplane mode) → 'noNetwork'.
 *     This is reliable and shown at once.
 *  2. ExiWave's own connection (socket) is up, or our server just answered → 'online', whatever else says.
 *  3. Android has a network but says it can't reach the internet (Wi-Fi without internet, data cut off).
 *     That check alone is NOT trusted — on many phones it is wrong on 5G / Private DNS / VPN (it showed a
 *     false "You're offline" before) — so it only counts once our server also failed to answer
 *     (a request or the Retry check failed with no response, or the socket has been down 8 s).
 * If Android says the internet IS reachable but our server doesn't answer, that is "server unavailable",
 * not "no internet": the banner stays away and the request shows its own error.
 */

export type NetSnap = { isConnected?: boolean | null; isInternetReachable?: boolean | null } | null | undefined
export type SocketSnap = { started: boolean; connected: boolean; downSince: number | null } | null | undefined
/** Order of the last answer from our server (ok) and the last request with no answer at all (fail): larger = later. */
export type ReachSnap = { ok: number | null; fail: number | null }
export type ConnStatus = 'online' | 'noNetwork' | 'noInternet'

/** How long the socket must be down before a "no internet" from Android is believed. */
export const SOCKET_DOWN_MS = 8000
/** A blip shorter than this (switching Wi-Fi → data, a lift) shows nothing. */
export const OFFLINE_GRACE_MS = 2000
/** The full card collapses to the small strip on its own after this long. */
export const CARD_AUTO_COLLAPSE_MS = 10_000
/** How long "Back online" stays. */
export const BACK_ONLINE_MS = 2500
/** The Retry / automatic internet check never runs more often than this. */
export const PROBE_MIN_GAP_MS = 5000

export function connectivityStatus(net: NetSnap, socket: SocketSnap, reach: ReachSnap, now: number): ConnStatus {
  if (net && net.isConnected === false) return 'noNetwork'
  if (socket && socket.connected) return 'online'
  if (!net || net.isInternetReachable !== false) return 'online'
  const serverSilent = reach.fail !== null && (reach.ok === null || reach.fail > reach.ok)
  if (serverSilent) return 'noInternet'
  if (socket && socket.started && socket.downSince !== null && now - socket.downSince >= SOCKET_DOWN_MS) return 'noInternet'
  return 'online'
}

/**
 * Pure: should the offline notice be showing now? `rawOfflineSince` = when the status last turned offline.
 * At launch (nothing has been online yet in this run) it shows at once; later, a short blip shows nothing.
 * Coming back online hides it at once.
 */
export function offlineShown(shown: boolean, rawOffline: boolean, rawOfflineSince: number | null, sawOnline: boolean, now: number): boolean {
  if (!rawOffline) return false
  if (shown || !sawOnline) return true
  return rawOfflineSince !== null && now - rawOfflineSince >= OFFLINE_GRACE_MS
}

/** Pure: which form the notice takes. 'card' = full card with Retry and ✕; 'strip' = small "Offline" line. */
export function noticeForm(offline: boolean, back: boolean, dismissed: boolean, shownAt: number | null, now: number): 'card' | 'strip' | 'back' | 'none' {
  if (!offline) return back ? 'back' : 'none'
  if (dismissed) return 'strip'
  if (shownAt !== null && now - shownAt >= CARD_AUTO_COLLAPSE_MS) return 'strip'
  return 'card'
}

/** Pure: may an internet check (probe) run now? Never two at once, never more often than PROBE_MIN_GAP_MS. */
export function mayProbe(running: boolean, lastProbeAt: number | null, now: number, force = false): boolean {
  if (running) return false
  if (force) return true
  return lastProbeAt === null || now - lastProbeAt >= PROBE_MIN_GAP_MS
}

/**
 * Pure: what kind of failure a request without a server answer is, for the sentence the person reads.
 * offline → "No internet connection"; timeout → "took too long"; anything else (DNS, refused, reset) →
 * the general "couldn't connect". Never the raw exception text.
 */
export function networkFailureKind(offline: boolean, code: string | null | undefined, message: string | null | undefined): 'offline' | 'timeout' | 'unreachable' {
  if (offline) return 'offline'
  if (code === 'ECONNABORTED' || code === 'ETIMEDOUT' || /timeout|timed out/i.test(message ?? '')) return 'timeout'
  return 'unreachable'
}

/** Pure: an HTTP status that means "our server is unavailable right now" (vs. a bug in the request). */
export function isServerUnavailable(status: number | null | undefined): boolean {
  return status === 502 || status === 503 || status === 504
}

/** Pure: a fresh restoration = we were showing offline and now we are online. */
export function restored(prev: ConnStatus, next: ConnStatus): boolean {
  return prev !== 'online' && next === 'online'
}

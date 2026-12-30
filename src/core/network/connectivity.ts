import { create } from 'zustand'
import {
  connectivityStatus, offlineShown, mayProbe, restored, OFFLINE_GRACE_MS, BACK_ONLINE_MS, SOCKET_DOWN_MS,
  type ConnStatus, type NetSnap, type SocketSnap, type ReachSnap
} from './connectivityModel'

/**
 * The ONE place ExiWave decides whether it is online (TC-09, 30 Nov). Everything else asks here: the
 * offline notice, React Query (no retries while offline, refetch when back), API error messages, calls
 * and the message re-send on reconnect. Screens must not run their own network checks.
 *
 * Fed by: Android's connectivity callbacks (expo-network: Wi-Fi / data / airplane mode, and whether the
 * network is validated as having internet), ExiWave's own socket, and every API call's outcome (an
 * answer from our server = online; no answer at all = possibly offline). When Android has a network but
 * says "no internet", one small check against our server settles it (also what Retry does). No polling.
 *
 * This file imports nothing native (only zustand and the pure model), so it loads anywhere — tests, and
 * early in start-up — without an import cycle. The Android side (expo-network listener, the server check)
 * lives in connectivityStart.ts, which feeds this file.
 */

type RestoreFn = () => void

interface ConnectivityState {
  status: ConnStatus
  /** The notice is showing (after the short grace period for blips). */
  offlineShown: boolean
  /** When the notice started showing (for the card → strip auto-collapse). */
  shownAt: number | null
  /** The person closed the card: only the small strip stays until we are back online. */
  dismissed: boolean
  /** "Back online" is showing until this time (0 = not). */
  backUntil: number
  /** A Retry / internet check is running. */
  checking: boolean
  dismiss: () => void
}

export const useConnectivity = create<ConnectivityState>((set) => ({
  status: 'online',
  offlineShown: false,
  shownAt: null,
  dismissed: false,
  backUntil: 0,
  checking: false,
  dismiss: () => set({ dismissed: true })
}))

let net: NetSnap = null
let socket: SocketSnap = null
const reach: ReachSnap = { ok: null, fail: null }
let sawOnline = false
let rawOfflineSince: number | null = null
let graceTimer: ReturnType<typeof setTimeout> | null = null
let socketTimer: ReturnType<typeof setTimeout> | null = null
let probing = false
let lastProbeAt: number | null = null
let started = false
let offlineExplained = false
let seq = 0
const restoreFns = new Set<RestoreFn>()
const statusFns = new Set<(s: ConnStatus) => void>()

/** Re-derive the status from everything we know and update the notice. Cheap; safe to call often. */
function recompute() {
  const now = Date.now()
  const prev = useConnectivity.getState()
  const status = connectivityStatus(net, socket, reach, now)
  const rawOffline = status !== 'online'
  if (!rawOffline) { rawOfflineSince = null; if (net && net.isConnected === true) sawOnline = true }
  else if (rawOfflineSince === null) rawOfflineSince = now
  const shown = offlineShown(prev.offlineShown, rawOffline, rawOfflineSince, sawOnline, now)

  // A blip: look again once the grace period is over.
  if (graceTimer) { clearTimeout(graceTimer); graceTimer = null }
  if (rawOffline && !shown && rawOfflineSince !== null) {
    graceTimer = setTimeout(() => { graceTimer = null; recompute() }, Math.max(0, rawOfflineSince + OFFLINE_GRACE_MS - now) + 20)
  }
  // "No internet" from Android + the socket down: becomes believable after SOCKET_DOWN_MS without any new event.
  if (socketTimer) { clearTimeout(socketTimer); socketTimer = null }
  if (!rawOffline && net?.isInternetReachable === false && socket && socket.started && !socket.connected && socket.downSince !== null) {
    socketTimer = setTimeout(() => { socketTimer = null; recompute() }, Math.max(0, socket.downSince + SOCKET_DOWN_MS - now) + 50)
  }

  const patch: Partial<ConnectivityState> = {}
  if (prev.status !== status) patch.status = status
  if (prev.offlineShown !== shown) {
    patch.offlineShown = shown
    patch.shownAt = shown ? now : null
    if (!shown) { patch.dismissed = false; patch.backUntil = prev.offlineShown ? now + BACK_ONLINE_MS : 0 }
  }
  if (Object.keys(patch).length) useConnectivity.setState(patch)
  if (prev.status !== status) {
    for (const fn of [...statusFns]) { try { fn(status) } catch { /* a listener's problem stays there */ } }
    if (restored(prev.status, status)) {
      offlineExplained = false
      for (const fn of [...restoreFns]) { try { fn() } catch { /* idem */ } }
    }
  }
}

/** Android's network state (from expo-network). */
export function feedNetworkState(s: { isConnected?: boolean | null; isInternetReachable?: boolean | null }) {
  const before = net
  net = { isConnected: s.isConnected ?? null, isInternetReachable: s.isInternetReachable ?? null }
  // A different network (or none): what our server said before is no longer evidence either way.
  const netChanged = !before || before.isConnected !== net.isConnected
  if (netChanged) { reach.ok = null; reach.fail = null }
  if (net.isInternetReachable === true) reach.fail = null
  recompute()
  // Android has a network but says "no internet": one quick check against our own server decides.
  if (net.isConnected !== false && net.isInternetReachable === false && (netChanged || before?.isInternetReachable !== false)) void checkInternet(false)
}

/** ExiWave's socket state (connected / down since). */
export function feedSocketState(s: NonNullable<SocketSnap>) {
  socket = s
  recompute()
}

type Probe = () => Promise<{ net: NetSnap | undefined; answered: boolean | null }>
let probeImpl: Probe | null = null
/** connectivityStart.ts hands in the real check (re-read Android's state, then ask our server). */
export function setInternetProbe(p: Probe) { probeImpl = p }
export function isStarted(): boolean { return started }
export function markStarted() { started = true }

/** Our server answered a request (any HTTP status): the internet works. */
export function reportServerAnswered() {
  const wasSilent = reach.fail !== null && (reach.ok === null || reach.fail > reach.ok)
  reach.ok = ++seq
  if (wasSilent || useConnectivity.getState().status !== 'online') recompute()
}

/** A request got no answer at all (no network, DNS, timeout, connection reset). */
export function reportNoAnswer() {
  reach.fail = ++seq
  recompute()
}

/** Right now, as best we know: is there no usable internet? Used to fail fast and to pick the message. */
export function isOfflineNow(): boolean {
  return useConnectivity.getState().status !== 'online'
}

/** Android says there is no network at all (the certain case). */
export function hasNoNetwork(): boolean {
  return useConnectivity.getState().status === 'noNetwork'
}

/**
 * True the first time it is asked during one offline period, then false until the connection has come
 * back: a pop-up explaining "you're offline" appears once, not for every message typed offline.
 */
export function explainOfflineOnce(): boolean {
  if (offlineExplained) return false
  offlineExplained = true
  return true
}

/** Called once each time the connection comes back (after being offline). Returns an unsubscribe. */
export function onConnectivityRestored(fn: RestoreFn): () => void {
  restoreFns.add(fn)
  return () => { restoreFns.delete(fn) }
}

/** Called whenever the status changes (React Query's onlineManager uses this). */
export function onConnectivityChange(fn: (s: ConnStatus) => void): () => void {
  statusFns.add(fn)
  return () => { statusFns.delete(fn) }
}

/**
 * Check now (the Retry button, and automatically when Android reports "no internet"): re-read the network
 * state, then ask our server's health endpoint (no sign-in, tiny) whether it can be reached. Any HTTP
 * answer means the internet works. Rate-limited so it never floods; Retry forces it.
 */
export async function checkInternet(force = true): Promise<ConnStatus> {
  if (!probeImpl || !mayProbe(probing, lastProbeAt, Date.now(), force)) return useConnectivity.getState().status
  probing = true
  lastProbeAt = Date.now()
  useConnectivity.setState({ checking: true })
  try {
    let r: Awaited<ReturnType<Probe>> = { net: undefined, answered: null }
    try { r = await probeImpl() } catch { /* treated as no answer below */ r = { net: undefined, answered: false } }
    if (r.net) net = { isConnected: r.net.isConnected ?? null, isInternetReachable: r.net.isInternetReachable ?? null }
    if (r.answered === true) reach.ok = ++seq
    else if (r.answered === false) reach.fail = ++seq
    recompute()
    return useConnectivity.getState().status
  } finally {
    probing = false
    useConnectivity.setState({ checking: false })
  }
}

/** Tests only. */
export function __resetConnectivityForTests() {
  offlineExplained = false
  net = null; socket = null; reach.ok = null; reach.fail = null; sawOnline = false; rawOfflineSince = null
  if (graceTimer) clearTimeout(graceTimer)
  if (socketTimer) clearTimeout(socketTimer)
  graceTimer = null; socketTimer = null; probing = false; lastProbeAt = null
  restoreFns.clear(); statusFns.clear(); probeImpl = null; started = false
  useConnectivity.setState({ status: 'online', offlineShown: false, shownAt: null, dismissed: false, backUntil: 0, checking: false })
}


import axios from 'axios'
import * as Network from 'expo-network'
import { APP_CONFIG } from '../config'
import { feedNetworkState, feedSocketState, setInternetProbe, isStarted, markStarted } from './connectivity'
import type { SocketSnap } from './connectivityModel'

/**
 * The Android side of the connectivity manager (TC-09): Android's own network callbacks via expo-network
 * (ConnectivityManager default-network callback: Wi-Fi / mobile data / airplane mode, and whether the
 * network is VALIDATED as having internet — not just "Wi-Fi is on"), ExiWave's socket, and the one small
 * server check used by Retry. Call startConnectivity() once at start-up (root layout). Idempotent.
 */
export function startConnectivity(realtime?: { connection: NonNullable<SocketSnap>; onConnection: (fn: (s: NonNullable<SocketSnap>) => void) => () => void }) {
  if (isStarted()) return
  markStarted()
  setInternetProbe(async () => {
    let net: Network.NetworkState | undefined
    try { net = await Network.getNetworkStateAsync() } catch { /* keep the last */ }
    if (net && net.isConnected === false) return { net, answered: null }   // no network: nothing to ask
    try {
      // Any HTTP answer (even an error status) proves the internet and our server are reachable.
      await axios.get(`${APP_CONFIG.apiBaseUrl}/actuator/health`, { timeout: 6000, validateStatus: () => true, headers: { 'X-Client': 'mobile' } })
      return { net, answered: true }
    } catch {
      return { net, answered: false }
    }
  })
  if (realtime) {
    try { feedSocketState(realtime.connection); realtime.onConnection(feedSocketState) } catch { /* tests */ }
  }
  try {
    let first = true
    void Network.getNetworkStateAsync().then((s) => { if (first) { first = false; feedNetworkState(s) } }).catch(() => {})
    Network.addNetworkStateListener((s) => { first = false; feedNetworkState(s) })
  } catch { /* expo-network unavailable (web) */ }
}

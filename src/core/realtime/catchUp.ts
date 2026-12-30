import { AppState } from 'react-native'
import * as Network from 'expo-network'
import * as Notifications from 'expo-notifications'
import { realtime } from './ws'
import { frameNeedsCatchUp, isRemoteMessagePush, networkRegained } from './catchUpModel'

/**
 * Pull missed messages automatically, so the chat list never needs a manual pull-to-refresh:
 *   - the realtime socket (re)connects, or says something is waiting (message.* frames),
 *   - the network comes back (the socket may take up to a minute of back-off to notice),
 *   - the app comes to the foreground,
 *   - a remote message push arrives while the app runs (the server only pushes when it thinks this
 *     device's socket is down — so the socket missed it).
 * Bursts are coalesced into one run; the run itself (message store sync) is single-flight.
 */
let runner: (() => Promise<void>) | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let installed = false

export function requestCatchUp(delayMs = 250): void {
  if (!runner || timer) return
  timer = setTimeout(() => {
    timer = null
    void runner?.().catch(() => {})
  }, delayMs)
}

/** Install once (idempotent). `run` = the message store's sync. */
export function installCatchUp(run: () => Promise<void>): void {
  runner = run
  if (installed) return
  installed = true
  realtime.on((f) => { if (frameNeedsCatchUp(f.type)) requestCatchUp() })
  try {
    AppState.addEventListener('change', (s) => { if (s === 'active') requestCatchUp() })
  } catch { /* tests */ }
  try {
    let prev: boolean | null | undefined = null
    void Network.getNetworkStateAsync().then((s) => { if (prev === null) prev = s.isConnected }).catch(() => {})
    Network.addNetworkStateListener((s) => {
      // Give the radio a moment to actually carry traffic before pulling.
      if (networkRegained(prev, s.isConnected)) requestCatchUp(1200)
      if (s.isConnected !== null && s.isConnected !== undefined) prev = s.isConnected
    })
  } catch { /* expo-network unavailable */ }
  try {
    Notifications.addNotificationReceivedListener((n) => {
      if (isRemoteMessagePush(n.request.trigger, n.request.content.data)) requestCatchUp()
    })
  } catch { /* notifications unavailable */ }
}

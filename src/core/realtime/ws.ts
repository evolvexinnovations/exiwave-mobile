import { Client, type IMessage , ReconnectionTimeMode } from '@stomp/stompjs'
import { AppState, type AppStateStatus } from 'react-native'
import * as Network from 'expo-network'
import { APP_CONFIG } from '../config'
import { useAuthStore } from '../auth/authStore'
import { ensureFreshToken } from '../auth/session'
import { networkRegained } from './catchUpModel'

/**
 * STOMP over the backend's native `/ws` endpoint (com.exiwave.realtime.WebSocketConfig).
 *   CONNECT header: Authorization: Bearer <jwt>
 *   SUBSCRIBE /user/queue/events   every per-user frame
 *   SEND /app/presence/ping, /app/messages/ack, /app/calls/{id}/signal
 * Frames: { type, data, ts }. Types the client reacts to:
 *   message.new, message.receipt, group.event, call.incoming, call.accepted,
 *   call.answered-elsewhere, call.signal, call.ended, status.new, circle.event,
 *   list.changed, reminder.changed, reminder.due, policy.changed
 */
export type RealtimeFrame = { type: string; data: Record<string, unknown>; ts: string }
type Listener = (frame: RealtimeFrame) => void
/** Socket state for the connectivity strip: started = signed in and trying; downSince = when it last dropped (ms). */
export type ConnectionState = { started: boolean; connected: boolean; downSince: number | null }
type ConnectionListener = (s: ConnectionState) => void

const USER_QUEUE = '/user/queue/events'

class RealtimeClient {
  private client: Client | null = null
  private listeners = new Set<Listener>()
  private appStateSub: { remove: () => void } | null = null
  private netSub: { remove: () => void } | null = null
  private lastNet: boolean | null | undefined = null
  private reconnecting = false
  private pingTimer: ReturnType<typeof setInterval> | null = null
  private failures = 0
  private conn: ConnectionState = { started: false, connected: false, downSince: null }
  private connListeners = new Set<ConnectionListener>()

  private setConn(patch: Partial<ConnectionState>) {
    const next = { ...this.conn, ...patch }
    if (next.started === this.conn.started && next.connected === this.conn.connected && next.downSince === this.conn.downSince) return
    this.conn = next
    this.connListeners.forEach((l) => { try { l(next) } catch { /* ignore */ } })
  }

  /** Current socket state (connected / since when it is down). */
  get connection(): ConnectionState { return this.conn }

  /** Follow the socket state (the offline strip uses it when Android can't tell). Returns an unsubscribe. */
  onConnection(l: ConnectionListener): () => void {
    this.connListeners.add(l)
    return () => { this.connListeners.delete(l) }
  }

  start() {
    if (this.client) return
    const client = new Client({
      brokerURL: APP_CONFIG.wsUrl,
      webSocketFactory: () => {
        const RNWebSocket = WebSocket as unknown as new (url: string, protocols: string[], options: object) => WebSocket
        return new RNWebSocket(APP_CONFIG.wsUrl, ['v12.stomp', 'v11.stomp', 'v10.stomp'], {
          headers: { Origin: APP_CONFIG.wsOrigin }
        })
      },
      forceBinaryWSFrames: true,
      appendMissingNULLonIncoming: true,
      // Exponential backoff with jitter (3 s → 60 s). A fixed delay made every phone reconnect in the same
      // second after a server rollout (thundering herd) and flip connected/disconnected for minutes.
      reconnectDelay: 3000,
      reconnectTimeMode: ReconnectionTimeMode.EXPONENTIAL,
      maxReconnectDelay: 60000,
      heartbeatIncoming: 20000,
      heartbeatOutgoing: 20000,
      beforeConnect: async () => {
        await ensureFreshToken()
        const { token } = useAuthStore.getState()
        client.connectHeaders = token ? { Authorization: `Bearer ${token}` } : {}
      },
      onConnect: () => {
        this.failures = 0
        this.setConn({ connected: true, downSince: null })
        client.subscribe(USER_QUEUE, (m) => this.dispatch(m))
        this.emitLocal({ type: 'realtime.connected', data: {}, ts: new Date().toISOString() })
        this.startPing()
      },
      onStompError: (frame) => {
        if (__DEV__) console.warn('[realtime] STOMP error', frame.headers['message'])
      },
      onWebSocketClose: () => {
        this.stopPing()
        this.failures++
        if (this.conn.connected || this.conn.downSince === null) this.setConn({ connected: false, downSince: this.conn.downSince ?? Date.now() })
      }
    })
    this.client = client
    this.setConn({ started: true, connected: false, downSince: Date.now() })
    client.activate()
    this.appStateSub = AppState.addEventListener('change', (s: AppStateStatus) => {
      if (s === 'active' && this.client && !this.client.connected) {
        this.reconnectNow()
      }
    })
    // Network back after an outage: the old socket is dead (often a new IP), but STOMP may still think
    // it's connected until heartbeats time out, or be sleeping in a back-off of up to 60 s. Reconnect
    // right away so missed messages and receipts arrive without pull-to-refresh.
    try {
      void Network.getNetworkStateAsync().then((st) => { if (this.lastNet === null) this.lastNet = st.isConnected }).catch(() => {})
      this.netSub = Network.addNetworkStateListener((st) => {
        const regained = networkRegained(this.lastNet, st.isConnected)
        if (st.isConnected !== null && st.isConnected !== undefined) this.lastNet = st.isConnected
        if (!regained || !this.client) return
        this.emitLocal({ type: 'realtime.network-restored', data: {}, ts: new Date().toISOString() })
        this.reconnectNow()
      })
    } catch { /* expo-network unavailable */ }
  }

  /** Drop the current socket (dead or not) and connect again now, skipping any back-off wait. */
  private reconnectNow() {
    const c = this.client
    if (!c || this.reconnecting) return
    this.reconnecting = true
    void c.deactivate().catch(() => {}).then(() => {
      this.reconnecting = false
      if (this.client === c) c.activate()
    })
  }

  async stop() {
    this.appStateSub?.remove()
    this.appStateSub = null
    this.netSub?.remove()
    this.netSub = null
    this.lastNet = null
    this.stopPing()
    const c = this.client
    this.client = null
    this.setConn({ started: false, connected: false, downSince: null })
    if (c) await c.deactivate()
  }

  on(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Acknowledge delivery over the socket (same semantics as POST /api/v1/messages/ack). */
  ack(acks: { envelopeId: string; state: 'DELIVERED' | 'PERSISTED' | 'READ' }[]) {
    if (!this.client?.connected || acks.length === 0) return
    this.client.publish({ destination: '/app/messages/ack', body: JSON.stringify({ acks }) })
  }

  /** Ephemeral typing / recording indicator (server applies group + personal policy and a TTL). */
  typing(req: { conversationType: 'DIRECT' | 'GROUP'; peerId?: string; groupId?: string; kind: 'TYPING' | 'RECORDING' | 'STOP' }) {
    if (!this.client?.connected) return
    this.client.publish({ destination: '/app/typing', body: JSON.stringify(req) })
  }

  /** Relay a call signal to the peer. */
  signal(callId: string, kind: string, payload: string) {
    if (!this.client?.connected) return
    this.client.publish({ destination: `/app/calls/${callId}/signal`, body: JSON.stringify({ kind, payload }) })
  }

  get connected() {
    return this.client?.connected ?? false
  }

  private startPing() {
    this.stopPing()
    this.pingTimer = setInterval(() => {
      if (this.client?.connected) this.client.publish({ destination: '/app/presence/ping', body: '{}' })
    }, 30000)
  }
  private stopPing() {
    if (this.pingTimer) clearInterval(this.pingTimer)
    this.pingTimer = null
  }

  private dispatch(message: IMessage) {
    let frame: RealtimeFrame
    try {
      frame = JSON.parse(message.body) as RealtimeFrame
    } catch {
      return
    }
    this.emitLocal(frame)
  }

  private emitLocal(frame: RealtimeFrame) {
    this.listeners.forEach((l) => {
      try {
        l(frame)
      } catch (e) {
        if (__DEV__) console.warn('[realtime] listener failed', e)
      }
    })
  }
}

export const realtime = new RealtimeClient()

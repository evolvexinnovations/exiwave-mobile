/**
 * Thin wrapper over react-native-webrtc for one call. SDP offer/answer and ICE candidates are
 * relayed through the backend (call.signal frames / REST); the backend never sees media. Requires a
 * development build; in Expo Go the import throws and calls are unavailable (handled by the caller).
 */
import type { IceServer } from '../../modules/types'
import { tNow } from '../i18n'
import { p2pMediaAttempts } from '../../features/calls/callConnectModel'

// Loaded lazily so the JS bundle still runs in Expo Go (where the native module is absent).
let RTC: typeof import('@livekit/react-native-webrtc') | null = null
function rtc() {
  if (!RTC) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    RTC = require('@livekit/react-native-webrtc')
  }
  return RTC!
}

export interface SessionCallbacks {
  onLocalStream: (url: string) => void
  onRemoteStream: (url: string) => void
  onConnected: () => void
  onFailed?: (reason: string) => void
  /** Media path interrupted / restored (network change, ICE restart in progress). */
  onReconnecting?: (reconnecting: boolean) => void
  sendSignal: (kind: string, payload: string) => void
  /** Video call, but the camera couldn't be opened: the call goes on with voice. */
  onCameraFailed?: () => void
}

/** Bounded ICE restarts per call: the user gets an honest "call failed" instead of endless retries. */
export const MAX_ICE_RESTARTS = 2

export class WebRtcSession {
  private pc: any = null
  private local: any = null
  private remoteSet = false
  private queuedCandidates: string[] = []   // ICE candidates that arrived before the remote description
  private isOfferer = false
  private restartTimer: ReturnType<typeof setTimeout> | null = null
  /** ICE restarts performed (quality metric). */
  reconnects = 0

  constructor(
    private readonly callId: string,
    private readonly media: 'AUDIO' | 'VIDEO',
    private readonly iceServers: IceServer[],
    private readonly cb: SessionCallbacks
  ) {}

  async start() {
    const { RTCPeerConnection, mediaDevices } = rtc()
    this.pc = new RTCPeerConnection({
      iceServers: this.iceServers.map((s) => ({ urls: s.urls, username: s.username ?? undefined, credential: s.credential ?? undefined }))
    })
    // Platform voice processing (hardware/WebRTC AEC, NS, AGC) — one stack, not layered on another.
    // Video calls fall back to voice when the camera can't be opened (busy, blocked on the lock
    // screen): an exception here used to leave the call stuck on "Connecting…" with no answer sent.
    let lastErr: unknown = null
    for (const want of p2pMediaAttempts(this.media)) {
      try {
        this.local = await mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } as unknown as boolean,
          video: want.video
        })
        if (this.media === 'VIDEO' && !want.video) this.cb.onCameraFailed?.()
        break
      } catch (e) { lastErr = e }
    }
    if (!this.local) throw lastErr ?? new Error(tNow('call.err.start'))
    this.local.getTracks().forEach((track: any) => this.pc.addTrack(track, this.local))
    this.cb.onLocalStream(this.local.toURL())
    this.pc.addEventListener('icecandidate', (e: any) => {
      if (e.candidate) this.cb.sendSignal('ice-candidate', JSON.stringify(e.candidate))
    })
    this.pc.addEventListener('track', (e: any) => {
      if (e.streams?.[0]) {
        this.remote = e.streams[0]
        // TC-128: a track arriving while on hold stays silent.
        if (!this.remoteAudioOn) this.remote.getAudioTracks?.().forEach((t: any) => (t.enabled = false))
        this.cb.onRemoteStream(e.streams[0].toURL())
      }
    })
    this.pc.addEventListener('connectionstatechange', () => {
      const st = this.pc?.connectionState
      if (st === 'connected') { if (this.restartTimer) { clearTimeout(this.restartTimer); this.restartTimer = null } this.cb.onReconnecting?.(false); this.cb.onConnected() }
      if (st === 'disconnected') {
        // Often transient (Wi-Fi ↔ mobile data). Give it a few seconds, then restart ICE (offerer only).
        this.cb.onReconnecting?.(true)
        if (!this.restartTimer) this.restartTimer = setTimeout(() => { this.restartTimer = null; void this.restartIce() }, 4000)
      }
      if (st === 'failed') {
        if (this.isOfferer && this.reconnects < MAX_ICE_RESTARTS) void this.restartIce()
        else this.cb.onFailed?.(tNow('call.err.network'))
      }
    })
  }

  /** New ICE credentials/candidates on the same call (network changed). Only the offerer drives it. */
  private async restartIce() {
    if (!this.pc || !this.isOfferer || this.pc.connectionState === 'connected') return
    if (this.reconnects >= MAX_ICE_RESTARTS) { this.cb.onFailed?.(tNow('call.err.network')); return }
    this.reconnects++
    try {
      const offer = await this.pc.createOffer({ iceRestart: true })
      await this.pc.setLocalDescription(offer)
      this.cb.sendSignal('offer', JSON.stringify(offer))
    } catch { this.cb.onFailed?.(tNow('call.err.network')) }
  }

  /** Raw stats for callQuality.summarizeStats. */
  async audioStats(): Promise<Record<string, unknown>[]> {
    const out: Record<string, unknown>[] = []
    try { const r = await this.pc?.getStats(); r?.forEach((v: Record<string, unknown>) => out.push(v)) } catch { /* ignore */ }
    return out
  }

  async createOffer() {
    this.isOfferer = true
    const offer = await this.pc.createOffer({})
    await this.pc.setLocalDescription(offer)
    this.cb.sendSignal('offer', JSON.stringify(offer))
  }

  async onSignal(kind: string, payload: string) {
    const { RTCSessionDescription, RTCIceCandidate } = rtc()
    if (!this.pc) return
    if (kind === 'offer') {
      await this.pc.setRemoteDescription(new RTCSessionDescription(JSON.parse(payload)))
      this.remoteSet = true
      await this.flushCandidates()
      const answer = await this.pc.createAnswer()
      await this.pc.setLocalDescription(answer)
      this.cb.sendSignal('answer', JSON.stringify(answer))
    } else if (kind === 'answer') {
      await this.pc.setRemoteDescription(new RTCSessionDescription(JSON.parse(payload)))
      this.remoteSet = true
      await this.flushCandidates()
    } else if (kind === 'ice-candidate') {
      // Candidates often arrive before the offer/answer; adding them early fails and they'd be lost.
      if (!this.remoteSet) { this.queuedCandidates.push(payload); return }
      try { await this.pc.addIceCandidate(new RTCIceCandidate(JSON.parse(payload))) } catch { /* malformed/late */ }
    }
  }

  private async flushCandidates() {
    const { RTCIceCandidate } = rtc()
    const list = this.queuedCandidates; this.queuedCandidates = []
    for (const c of list) { try { await this.pc.addIceCandidate(new RTCIceCandidate(JSON.parse(c))) } catch { /* ignore */ } }
  }

  setMuted(muted: boolean) {
    this.local?.getAudioTracks().forEach((t: any) => (t.enabled = !muted))
  }
  /** TC-128: the other person's voice off (normal phone call took over) and back on. */
  private remote: any = null
  private remoteAudioOn = true
  setRemoteAudioEnabled(on: boolean) {
    this.remoteAudioOn = on
    try { this.remote?.getAudioTracks?.().forEach((t: any) => (t.enabled = on)) } catch { /* closed */ }
  }
  setCameraEnabled(on: boolean) {
    this.local?.getVideoTracks().forEach((t: any) => (t.enabled = on))
  }

  close() {
    if (this.restartTimer) { clearTimeout(this.restartTimer); this.restartTimer = null }
    try { this.local?.getTracks().forEach((t: any) => t.stop()) } catch { /* noop */ }
    try { this.pc?.close() } catch { /* noop */ }
    this.pc = null
    this.local = null
  }
}

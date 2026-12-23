/**
 * LiveKit transport for a call: the backend mints a room token per call (room = call id); both
 * phones join the room and LiveKit's SFU relays media — no TURN setup, works across any mobile
 * network, and group calls become possible. Audio/video are still end-to-end DTLS-SRTP encrypted
 * phone↔LiveKit; LiveKit never stores media. Loaded lazily (native module absent in Expo Go).
 */
import type { Room as RoomT, RemoteParticipant, RemoteTrackPublication, LocalTrackPublication, Participant, TrackPublication } from 'livekit-client'
import { tNow } from '../i18n'
import { cameraAttempts, peerPresentAfterJoin, videoQualityFor } from '../../features/calls/callConnectModel'

export type TrackRef = {
  participant: Participant; publication: TrackPublication; source: 'camera' | 'microphone' | 'screen_share' | 'screen_share_audio' | 'unknown'
  /** TC-293: bumps whenever my camera is (re)published or turned back on, so the preview renderer is recreated. */
  rev?: number
}

let lk: typeof import('@livekit/react-native') | null = null
let lkc: typeof import('livekit-client') | null = null
let globalsDone = false
export function livekit() {
  if (!lk) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    lk = require('@livekit/react-native')
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    lkc = require('livekit-client')
    if (!globalsDone) { lk!.registerGlobals(); globalsDone = true }
  }
  return { rn: lk!, client: lkc! }
}

export interface LiveKitCallbacks {
  onLocalVideo: (ref: TrackRef | null) => void
  onRemoteVideo: (ref: TrackRef | null) => void
  onRemoteJoined: () => void
  onRemoteLeft: () => void
  onFailed: (reason: string) => void
  /** Group calls: per-participant video tracks (identity = userId) and who is in the room. */
  onParticipantVideo?: (identity: string, ref: TrackRef | null) => void
  onParticipants?: (identities: string[]) => void
  /** Small JSON messages from other participants (captions, etc.). */
  onData?: (from: string, payload: Record<string, unknown>) => void
  /** Media path interrupted (network change) / restored — shown as "Reconnecting…" on the call screen. */
  onReconnecting?: (reconnecting: boolean) => void
  /** Who is speaking right now (identities = userIds, the local one included). */
  onSpeakers?: (identities: string[]) => void
  /** The camera couldn't be published (the call itself goes on with voice). */
  onCameraFailed?: () => void
  /**
   * Screen sharing ended without us asking (the person tapped "Stop sharing" in Android's own chip,
   * the permission was revoked, or capture died) — TC-126: the call screen must stop saying "sharing".
   */
  onScreenShareEnded?: () => void
  /**
   * TC-140: LiveKit gave up its own reconnect attempts (internet gone too long). With this set, the
   * session reports a lost connection (the call recovers by joining again) instead of a failed call.
   * `wasSharing` = my screen was being shared when it dropped (that capture is gone).
   */
  onConnectionLost?: (wasSharing: boolean, carry: StoppableTrack | null) => void
  /** TC-140: the other person's connection dropped (true) / came back (false) — e.g. while they share. */
  onPeerInterrupted?: (interrupted: boolean) => void
}

/** Audio outputs LiveKit can route to on Android. */
export type AudioRoute = 'earpiece' | 'speaker' | 'headset' | 'bluetooth'

/** A local track we may stop / hand over (LiveKit LocalTrack). */
export type StoppableTrack = { stop: () => void; mediaStreamTrack?: { readyState?: string } }
function stopTrack(t: StoppableTrack | null | undefined) { try { t?.stop() } catch { /* already stopped */ } }
function isLive(t: StoppableTrack | null | undefined): t is StoppableTrack { return !!t && t.mediaStreamTrack?.readyState !== 'ended' }

export class LiveKitSession {
  private room: RoomT | null = null
  /** Number of media reconnections during this call (quality metric). */
  reconnects = 0
  private remoteVolume = 1
  /** Mute chosen before the room finished connecting (applied once it does). */
  private wantMuted = false
  private wantCamera = true
  private closed = false
  constructor(private readonly media: 'AUDIO' | 'VIDEO', readonly cb: LiveKitCallbacks) {}
  /** Hot-swap the data listener (captions attach/detach while the call runs). */
  setDataListener(fn: LiveKitCallbacks['onData']) { this.cb.onData = fn }
  /** Extra data listeners next to the captions one (call reactions, raised hands). Returns an unsubscribe. */
  private dataListeners = new Set<NonNullable<LiveKitCallbacks['onData']>>()
  addDataListener(fn: NonNullable<LiveKitCallbacks['onData']>): () => void { this.dataListeners.add(fn); return () => { this.dataListeners.delete(fn) } }
  /** This phone's identity in the room (= my userId), once connected. */
  get localIdentity(): string | null { return this.room?.localParticipant.identity ?? null }

  async connect(url: string, token: string): Promise<void> {
    const { rn, client } = livekit()
    // ONE routing owner: LiveKit. Its default Android order puts the LOUDSPEAKER before the earpiece,
    // so unconfigured voice calls came out of the speaker (echo, feedback) while incall-manager tried
    // to force the earpiece. Voice: Bluetooth > wired headset > earpiece > speaker. Video: speaker first.
    await rn.AudioSession.configureAudio({
      android: {
        preferredOutputList: this.media === 'VIDEO' ? ['bluetooth', 'headset', 'speaker', 'earpiece'] : ['bluetooth', 'headset', 'earpiece', 'speaker'],
        audioTypeOptions: rn.AndroidAudioTypePresets.communication
      },
      ios: { defaultOutput: this.media === 'VIDEO' ? 'speaker' : 'earpiece' }
    }).catch(() => {})
    await rn.AudioSession.startAudioSession().catch(() => {})
    // Simulcast + 720p cap: phones receive small layers for thumbnails and only the active speaker in
    // full quality — same picture, a fraction of the bandwidth (this is the LiveKit cost lever).
    // 18 Dec (owner: "video clarity is missing"): adaptiveStream picks the layer from the size the video view
    // reports — on React Native that size isn't reliable, so phones were sent the 180p/360p layer even full
    // screen. Now the layer is chosen here (TrackSubscribed below): full quality in a 1:1 call, medium when
    // several people share the screen.
    const room = new client.Room({
      adaptiveStream: false,
      dynacast: true,
      videoCaptureDefaults: { resolution: client.VideoPresets.h720.resolution, facingMode: 'user' },
      publishDefaults: { simulcast: true, videoEncoding: client.VideoPresets.h720.encoding, videoSimulcastLayers: [client.VideoPresets.h180, client.VideoPresets.h360] },
      audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      // TC-140: when the connection is lost for good, keep the local tracks ALIVE (not stopped) so the screen
      // capture survives and is published again in the rejoined room — no new Android capture prompt.
      // Everything is stopped explicitly instead: close() and a deliberate "stop sharing" stop their tracks.
      stopLocalTrackOnUnpublish: false
    })
    this.room = room
    const { RoomEvent, Track } = client
    const refOf = (p: Participant, pub: TrackPublication): TrackRef => ({ participant: p, publication: pub, source: pub.source === Track.Source.ScreenShare ? 'screen_share' : 'camera' })
    const ids = () => [...room.remoteParticipants.values()].map((p) => p.identity)
    room.on(RoomEvent.ParticipantConnected, () => { this.cb.onRemoteJoined(); this.cb.onParticipants?.(ids()) })
    room.on(RoomEvent.ParticipantDisconnected, (p: RemoteParticipant) => { this.cb.onRemoteVideo(null); this.cb.onParticipantVideo?.(p.identity, null); this.cb.onRemoteLeft(); this.cb.onParticipants?.(ids()) })
    // What to show of a person: their shared screen while they share (TC-341 — it used to be replaced by their
    // camera whenever the camera was subscribed or unmuted after it), else their camera, else nothing.
    const bestVideo = (p: RemoteParticipant): TrackRef | null => {
      const live = [...p.videoTrackPublications.values()].filter((x) => x.isSubscribed && x.track && !x.isMuted)
      const pick = live.find((x) => x.source === Track.Source.ScreenShare) ?? live[0]
      return pick ? refOf(p, pick) : null
    }
    const showBest = (p: Participant) => {
      if (p === room.localParticipant) return
      const v = bestVideo(p as RemoteParticipant)
      this.cb.onRemoteVideo(v); this.cb.onParticipantVideo?.(p.identity, v)
    }
    room.on(RoomEvent.TrackSubscribed, (_track, pub: RemoteTrackPublication, p: RemoteParticipant) => {
      if (pub.kind !== Track.Kind.Video) return
      try { pub.setVideoQuality(videoQualityFor(room.remoteParticipants.size, pub.source === Track.Source.ScreenShare) === 'high' ? client.VideoQuality.HIGH : client.VideoQuality.MEDIUM) } catch { /* older SDK */ }
      showBest(p)
    })
    // When someone stops sharing their screen, fall back to their camera (if it's on).
    room.on(RoomEvent.TrackUnsubscribed, (_t, pub: RemoteTrackPublication, p: RemoteParticipant) => { if (pub.kind === Track.Kind.Video) showBest(p) })
    room.on(RoomEvent.TrackMuted, (pub: TrackPublication, p: Participant) => { if (pub.kind === Track.Kind.Video) showBest(p) })
    room.on(RoomEvent.TrackUnmuted, (pub: TrackPublication, p: Participant) => { if (pub.kind === Track.Kind.Video) showBest(p) })
    // TC-293: my own camera preview. A fresh ref (new rev) on every publish and every unmute — LiveKit restarts the
    // camera with a NEW capture when it is turned back on — and none while it is off or gone, so the preview never
    // keeps a renderer bound to a stopped capture (a black box).
    // (Never from a session that is closing: its unpublish must not clear the preview of the room that replaced it.)
    const localCam = (pub: TrackPublication) => !this.closed && this.room === room && pub.kind === Track.Kind.Video && pub.source !== Track.Source.ScreenShare
    const emitLocal = (pub: TrackPublication) => this.cb.onLocalVideo({ ...refOf(room.localParticipant, pub), rev: ++this.localRev })
    room.on(RoomEvent.LocalTrackPublished, (pub: LocalTrackPublication) => { if (localCam(pub)) emitLocal(pub) })
    room.on(RoomEvent.LocalTrackUnpublished, (pub: LocalTrackPublication) => { if (localCam(pub)) this.cb.onLocalVideo(null) })
    room.on(RoomEvent.TrackMuted, (pub: TrackPublication, p: Participant) => { if (p === room.localParticipant && localCam(pub)) this.cb.onLocalVideo(null) })
    room.on(RoomEvent.TrackUnmuted, (pub: TrackPublication, p: Participant) => { if (p === room.localParticipant && localCam(pub)) emitLocal(pub) })
    // Android stopped the capture (system "Stop sharing" chip, permission revoked): LiveKit unpublishes the
    // ended screen track. Report it so the button and banner go back to "not sharing".
    room.on(RoomEvent.LocalTrackPublished, (pub: LocalTrackPublication) => {
      if (pub.track) this.localTracks.add(pub.track as unknown as StoppableTrack)
      if (pub.source === Track.Source.ScreenShare && pub.track) this.screenTrack = pub.track as unknown as StoppableTrack
    })
    room.on(RoomEvent.LocalTrackUnpublished, (pub: LocalTrackPublication) => {
      // Only a share Android ended while we're connected (system "Stop sharing" chip, permission revoked);
      // the unpublish during a lost connection is not the person's choice (the capture is kept, see above).
      if (pub.source !== Track.Source.ScreenShare || !this.sharing || room.state !== 'connected') return
      this.sharing = false
      stopTrack(this.screenTrack); this.screenTrack = null
      try { this.cb.onScreenShareEnded?.() } catch { /* ignore */ }
    })
    room.on(RoomEvent.DataReceived, (bytes: Uint8Array, p?: RemoteParticipant) => {
      let payload: Record<string, unknown>
      try { payload = JSON.parse(new TextDecoder().decode(bytes)) } catch { return }
      try { this.cb.onData?.(p?.identity ?? '', payload) } catch { /* ignore */ }
      this.dataListeners.forEach((fn) => { try { fn(p?.identity ?? '', payload) } catch { /* ignore */ } })
    })
    room.on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => { try { this.cb.onSpeakers?.(speakers.map((x) => x.identity)) } catch { /* ignore */ } })
    // DisconnectReason is a numeric enum: compare against it, not its name. Our own hang-up, the
    // other side ending the call (room closed / we were removed) and a duplicate join are normal ends.
    const DR = client.DisconnectReason as unknown as Record<string, number>
    const normal = new Set([DR.CLIENT_INITIATED, DR.ROOM_DELETED, DR.PARTICIPANT_REMOVED, DR.DUPLICATE_IDENTITY].filter((x) => typeof x === 'number'))
    room.on(RoomEvent.Disconnected, (reason?: number) => {
      if (this.closed || (reason !== undefined && normal.has(reason))) return
      if (reason === undefined && !this.cb.onConnectionLost) return
      const wasSharing = this.sharing
      this.sharing = false
      // The screen capture is still running if Android didn't end it: hand it over to the next session.
      const carry = wasSharing && isLive(this.screenTrack) ? this.screenTrack : null
      if (this.cb.onConnectionLost) { try { this.cb.onConnectionLost(wasSharing, carry) } catch { /* ignore */ } return }
      this.cb.onFailed(tNow('call.err.disconnected'))
    })
    // The other person's connection: 'lost' quality = their packets stopped (internet gone on their side).
    room.on(RoomEvent.ConnectionQualityChanged, (quality: unknown, p: Participant) => {
      if (!p || p.identity === room.localParticipant.identity) return
      try { this.cb.onPeerInterrupted?.(String(quality) === 'lost') } catch { /* ignore */ }
    })
    room.on(RoomEvent.Reconnecting, () => { this.reconnects++; this.cb.onReconnecting?.(true) })
    room.on(RoomEvent.Reconnected, () => this.cb.onReconnecting?.(false))
    // Keep the listener's chosen remote volume (translated-audio mode) for tracks that arrive later.
    room.on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind !== Track.Kind.Audio) return
      const v = this.effectiveVolume()
      if (v !== 1) (track as { setVolume?: (v: number) => void }).setVolume?.(v)
      if (this.audioSuspended) { const m = (track as { mediaStreamTrack?: { enabled: boolean } }).mediaStreamTrack; if (m) m.enabled = false }
    })
    try {
      await room.connect(url, token)
    } catch (e) {
      if (this.closed) return
      this.cb.onFailed(e instanceof Error ? e.message : tNow('call.err.join'))
      throw e
    }
    // Hung up while we were still connecting: leave without ever turning the mic/camera on.
    if (this.closed) { void room.disconnect(); return }
    // The phone that joins second never gets ParticipantConnected for the one already here: count them
    // now, BEFORE publishing. (Video calls used to stay on "Connecting…" while the camera was being
    // published, and for good when that failed — the whole join was treated as failed.)
    if (peerPresentAfterJoin(room.remoteParticipants.size)) this.cb.onRemoteJoined()
    this.cb.onParticipants?.(ids())
    // Publishing is best effort from here on: the room is joined; a mic or camera problem is shown,
    // never turned into a failed call.
    try {
      await room.localParticipant.setMicrophoneEnabled(true)
      if (this.closed) { void room.disconnect(); return }
      if (this.wantMuted) await room.localParticipant.setMicrophoneEnabled(false)
    } catch { /* reported just below */ }
    // Make a silent failure visible: if no audio track got published (permission denied, mic busy,
    // capture error) the call would "connect" with nobody hearing anything.
    if (room.localParticipant.audioTrackPublications.size === 0 && !this.closed) this.cb.onFailed(tNow('call.err.micPermission'))
    if (this.media === 'VIDEO' && this.wantCamera && !this.closed) await this.publishCamera()
    if (this.closed) { void room.disconnect(); return }
    // Already-published remote video (we joined second)
    room.remoteParticipants.forEach((p) => p.videoTrackPublications.forEach((pub) => { if (pub.isSubscribed && pub.track) { this.cb.onRemoteVideo(refOf(p, pub)); this.cb.onParticipantVideo?.(p.identity, refOf(p, pub)) } }))
  }

  /**
   * Turn the camera on: 720p with simulcast first, then a plain 360p layer. If neither works (camera
   * busy or blocked, e.g. answered from the lock screen; encoder or network refusing the publish) the
   * call goes on with voice and onCameraFailed tells the screen; toggling the camera tries again.
   */
  private async publishCamera(): Promise<boolean> {
    const room = this.room
    if (!room) return false
    const { client } = livekit()
    for (const a of cameraAttempts()) {
      if (this.closed || !this.wantCamera || this.room !== room) return false
      try {
        const preset = client.VideoPresets[a.resolution]
        await room.localParticipant.setCameraEnabled(true,
          { resolution: preset.resolution, facingMode: 'user' },
          a.simulcast ? { simulcast: true, videoEncoding: preset.encoding, videoSimulcastLayers: [client.VideoPresets.h180, client.VideoPresets.h360] } : { simulcast: false, videoEncoding: preset.encoding })
        return true
      } catch {
        try { await room.localParticipant.setCameraEnabled(false) } catch { /* ignore */ }
      }
    }
    if (!this.closed) this.cb.onCameraFailed?.()
    return false
  }

  /** Send a small JSON message to everyone in the room (reliable). */
  async sendData(payload: Record<string, unknown>): Promise<void> {
    try { await this.room?.localParticipant.publishData(new TextEncoder().encode(JSON.stringify(payload)), { reliable: true }) } catch { /* ignore */ }
  }
  /** Available outputs (Android: earpiece/speaker/headset/bluetooth as connected). */
  async outputs(): Promise<AudioRoute[]> {
    try { return ((await livekit().rn.AudioSession.getAudioOutputs()) as string[]).filter((o): o is AudioRoute => ['earpiece', 'speaker', 'headset', 'bluetooth'].includes(o)) } catch { return [] }
  }
  /** Route call audio. iOS only distinguishes speaker vs default. */
  async setOutput(route: AudioRoute): Promise<void> {
    const { rn } = livekit()
    const { Platform } = require('react-native') as typeof import('react-native') // eslint-disable-line @typescript-eslint/no-require-imports
    try { await rn.AudioSession.selectAudioOutput(Platform.OS === 'ios' ? (route === 'speaker' ? 'force_speaker' : 'default') : route) } catch { /* ignore */ }
  }
  /** Listener-side volume of the other people's original audio (1 = normal, 0.15 = ducked under a translation). */
  setRemoteVolume(v: number) {
    this.remoteVolume = Math.max(0, Math.min(1, v))
    this.applyRemoteVolume()
  }
  /** TC-128: a normal phone call took over — the other people's voices go silent on THIS phone (and back). */
  private audioSuspended = false
  setRemoteAudioSuspended(on: boolean) {
    this.audioSuspended = on
    this.applyRemoteVolume()
  }
  private effectiveVolume(): number { return this.audioSuspended ? 0 : this.remoteVolume }
  private applyRemoteVolume() {
    const v = this.effectiveVolume()
    this.room?.remoteParticipants.forEach((p) => p.audioTrackPublications.forEach((pub) => {
      const t = pub.track as { setVolume?: (x: number) => void; mediaStreamTrack?: { enabled: boolean } } | undefined
      t?.setVolume?.(v)
      // Also stop the track itself while on hold, so no sound reaches the speaker at all.
      if (t?.mediaStreamTrack) t.mediaStreamTrack.enabled = !this.audioSuspended
    }))
  }
  /**
   * After a phone call the phone app has reset the audio mode and taken audio focus: start our audio
   * session again (communication mode + focus) so the call is heard and the mic works.
   */
  async resumeAudioSession(): Promise<void> {
    const { rn } = livekit()
    try { await rn.AudioSession.startAudioSession() } catch { /* already running */ }
  }
  /** Raw WebRTC stats for the audio tracks (sender + receivers), for callQuality.summarizeStats. */
  async audioStats(): Promise<Record<string, unknown>[]> {
    const out: Record<string, unknown>[] = []
    const room = this.room; if (!room) return out
    const add = async (t: { getRTCStatsReport?: () => Promise<RTCStatsReport | undefined> } | undefined) => {
      try { const r = await t?.getRTCStatsReport?.(); r?.forEach((v) => out.push(v as unknown as Record<string, unknown>)) } catch { /* ignore */ }
    }
    for (const pub of room.localParticipant.audioTrackPublications.values()) await add(pub.track as never)
    for (const p of room.remoteParticipants.values()) for (const pub of p.audioTrackPublications.values()) await add(pub.track as never)
    return out
  }
  setMuted(muted: boolean) {
    this.wantMuted = muted
    const r = this.room
    if (r && r.state === 'connected') void r.localParticipant.setMicrophoneEnabled(!muted)
  }
  setCameraEnabled(on: boolean) {
    this.wantCamera = on
    const r = this.room
    if (!r || r.state !== 'connected') return
    if (on) void this.publishCamera()
    else void r.localParticipant.setCameraEnabled(false).catch(() => {})
  }
  /** Share this phone's screen with everyone in the call (Android shows a system prompt first). */
  /** Is my screen being shared (as far as we asked)? */
  private sharing = false
  private localRev = 0
  /** Every local track this session published (stopped by close()) and the screen one. */
  private localTracks = new Set<StoppableTrack>()
  private screenTrack: StoppableTrack | null = null
  /**
   * Start / stop sharing this phone's screen. 'denied' = the person said no to Android's capture prompt.
   * One capture at a time: asking to start while already sharing does nothing.
   */
  async setScreenShare(on: boolean): Promise<'on' | 'off' | 'denied' | 'failed'> {
    const r = this.room
    if (!r || r.state !== 'connected') return on ? 'failed' : 'off'
    if (on && this.sharing) return 'on'
    if (!on) this.sharing = false
    try {
      await r.localParticipant.setScreenShareEnabled(on)
      // Tracks are no longer stopped on unpublish (TC-140): a deliberate stop ends the capture itself.
      if (!on) { stopTrack(this.screenTrack); this.screenTrack = null }
      this.sharing = on
      return on ? 'on' : 'off'
    } catch (e) {
      this.sharing = false
      const msg = e instanceof Error ? `${e.name} ${e.message}` : String(e)
      return /NotAllowed|denied|Permission/i.test(msg) ? 'denied' : 'failed'
    }
  }
  async flipCamera() {
    const { client } = livekit()
    const pub = this.room?.localParticipant.getTrackPublication(client.Track.Source.Camera)
    const track = pub?.track as { restartTrack?: (o: { facingMode: string }) => Promise<void>; mediaStreamTrack?: { getSettings?: () => { facingMode?: string } } } | undefined
    if (!track?.restartTrack) return
    const cur = track.mediaStreamTrack?.getSettings?.()?.facingMode
    const ok = await track.restartTrack({ facingMode: cur === 'environment' ? 'user' : 'environment' }).then(() => true, () => false)
    // A new capture: bind the preview to it afresh (TC-293).
    if (ok && pub && this.room) this.cb.onLocalVideo({ participant: this.room.localParticipant, publication: pub, source: 'camera', rev: ++this.localRev })
  }
  /**
   * After a lost connection: publish the still-running screen capture of the previous session in this
   * room (TC-140) — sharing resumes without asking Android again. false = it couldn't (capture ended).
   */
  async republishScreen(track: StoppableTrack): Promise<boolean> {
    const r = this.room
    if (!r || r.state !== 'connected' || !isLive(track)) return false
    const { client } = livekit()
    try {
      await r.localParticipant.publishTrack(track as never, { source: client.Track.Source.ScreenShare } as never)
      this.screenTrack = track
      this.sharing = true
      return true
    } catch { return false }
  }

  /** `keep`: a screen capture handed over to the next session (not stopped). */
  close(keep?: StoppableTrack | null) {
    this.closed = true
    const r = this.room; this.room = null
    try { void r?.disconnect() } catch { /* noop */ }
    // stopLocalTrackOnUnpublish is off: stop our own tracks here (mic, camera, screen) — never the one kept.
    for (const t of this.localTracks) if (t !== keep) stopTrack(t)
    this.localTracks.clear()
    if (this.screenTrack !== keep) stopTrack(this.screenTrack)
    this.screenTrack = null
    try { void livekit().rn.AudioSession.stopAudioSession() } catch { /* noop */ }
  }
}

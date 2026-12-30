import { callAudio } from './callAudio'
import { LiveKitSession, type TrackRef, type AudioRoute, type StoppableTrack } from './livekitSession'
import { create } from 'zustand'
import { Platform, PermissionsAndroid, AppState, Alert } from 'react-native'
import { callsApi } from '../../modules/calls'
import { callLinksApi } from '../../modules/round5'
import { ExiCalls } from '../../../modules/exi-calls'
import { parNow } from '../i18n/extra/parity'
import { realtime, type RealtimeFrame } from '../realtime/ws'
import type { CallView } from '../../modules/types'
import { WebRtcSession } from './webrtc'
import { tNow } from '../i18n'
import { dismissCallNotifications } from '../push/push'
import { summarizeStats, qualityLevel, type QualityReport } from './callQuality'
import { silenceIfUnknown } from '../../features/calls/silence'
import { canLeaveMessage, LEAVE_MESSAGE_SCREEN_MS } from '../../features/calls/missedCallModel'
import { incomingWhile, parseHold, holdAction, startGate, type CallInterruption } from '../../features/calls/phoneCallModel'
import { captureHidden, parseShareVis, shareJustStopped } from '../../features/calls/screenShareModel'
import { call1201Now } from '../i18n/extra/call1201'
import { callNow } from '../i18n/extra/call1130'
import { qCallNow } from '../i18n/extra/qa1109Call'
import { alertingFromPoll, shouldRetryJoin, retryRingingReport, ALERT_POLL_EVERY_MS, ALERT_POLL_FIRST_MS, ALERT_POLL_MAX, JOIN_RETRY_DELAY_MS, RINGING_RETRY_MS } from '../../features/calls/callConnectModel'
import type { ApiError } from '../../shared/errors'
import { incomingDecision, ringingOver, INCOMING_CHECK_MS } from '../../features/calls/r1116CallModel'
import { queryClient } from '../query'
import { isOfflineNow } from '../network/connectivity'
import { rejoinRefused, shareAfterRejoin, type RecoveryState } from '../../features/calls/recoveryModel'
import { netNow } from '../i18n/extra/net1130'
import { lkNow, callDenialKey } from '../i18n/extra/look1221'
import { privacyRefusal } from '../../features/chat/r1123Model'

/**
 * Call state machine on the client, mirroring the backend's RINGING → ACCEPTED → CONNECTED → ENDED.
 *
 * Outgoing:  phase 'outgoing' + alerting=false  → "Calling…"  (server reached, no callee device yet)
 *            phase 'outgoing' + alerting=true   → "Ringing…"  + ringback (a callee device is ringing)
 *            call.accepted                      → phase 'active', "Connecting…" until media flows
 *            media connected                    → timer runs ("Connected" is never shown before media)
 * Incoming:  phase 'incoming' (ringtone)        → accept → 'active' / decline → idle
 * Tones are owned by callAudio (pure policy in callTones.ts). Signalling flows over REST + STOMP;
 * media is LiveKit (preferred) or P2P WebRTC with TURN and never touches the backend.
 */
export type CallPhase = 'idle' | 'outgoing' | 'incoming' | 'active' | 'ended'

interface CallState {
  phase: CallPhase
  call: CallView | null
  peerId: string | null
  media: 'AUDIO' | 'VIDEO'
  /** Outgoing only: a callee device confirmed it is ringing. */
  alerting: boolean
  /** Media path interrupted; the call is still up and recovering. */
  reconnecting: boolean
  /**
   * TC-140 media recovery after the internet dropped:
   *  'none' · 'waiting' (connection lost, waiting for internet / rejoining) · 'failed' (couldn't rejoin in
   *  time: Retry or End) · 'shareAgain' (back, but my screen capture ended with the connection: offer to share again).
   */
  recovery: RecoveryState
  /** My screen was being shared when the connection dropped. */
  shareInterrupted: boolean
  /** TC-342: I share one app and it isn't on my screen — the other person sees nothing until it is. */
  shareHidden: boolean
  /** TC-342: the other person's shared app isn't on their screen (their phone said so): "Paused", not a black box. */
  peerSharePaused: boolean
  /** The other person's connection dropped (their picture / shared screen is frozen until they're back). */
  peerInterrupted: boolean
  /** Retry the recovery now (the "Retry" button). */
  retryRecovery: () => void
  /** Share the screen again after recovery ("Share again"), or drop the offer ("Not now"). */
  resumeScreenShare: (again: boolean) => void
  /** Why the call ended (DECLINED, BUSY, TIMEOUT, CANCELLED, FAILED, COMPLETED…), shown briefly. */
  endReason: string | null
  muted: boolean
  cameraOn: boolean
  speakerOn: boolean
  /** LiveKit calls: current output and the outputs currently available (earpiece/speaker/headset/bluetooth). */
  route: AudioRoute | null
  routes: AudioRoute[]
  /** Call screen hidden so the user can use the app; a "Return to call" bar stays on top. */
  minimized: boolean
  setMinimized: (v: boolean) => void
  /** When media started flowing (ms epoch), so the timer survives minimising the call screen. */
  connectedAtMs: number | null
  /** Plain-language connection quality from live stats ("weak connection" hint). */
  quality: 'good' | 'weak' | 'poor' | null
  localStreamUrl: string | null
  remoteStreamUrl: string | null
  session: WebRtcSession | null
  /** LiveKit transport (preferred when the server has LiveKit configured). */
  lk: LiveKitSession | null
  localVideo: TrackRef | null
  remoteVideo: TrackRef | null
  remoteJoined: boolean
  flipCamera: () => void
  /** Group call (when set, this is a group call rather than a 1:1 call). */
  group: { callId: string; groupId: string; starterId: string; participants: string[]; linkToken?: string; title?: string } | null
  participantVideos: Record<string, TrackRef>
  startGroupCall: (groupId: string, media: 'AUDIO' | 'VIDEO') => Promise<void>
  joinGroupCall: (callId: string, groupId: string, media: 'AUDIO' | 'VIDEO') => Promise<void>
  /** Join a call through a call link (anyone with the link; same conference-room screen as group calls). */
  joinLinkCall: (token: string, media: 'AUDIO' | 'VIDEO', title: string) => Promise<void>
  /** Screen sharing (LiveKit calls): Android needs a foreground service while the screen is captured. */
  screenSharing: boolean
  toggleScreenShare: () => Promise<void>
  /** 29 Dec (tester row 52): turn a voice call into a video call (my camera on; asks for the camera first). */
  switchToVideo: () => Promise<void>
  /** From a push tap / banner: show the incoming screen for an active group call. */
  presentGroupIncoming: (callId: string, groupId: string, starterId: string, media: 'AUDIO' | 'VIDEO') => void
  /** Incoming 1:1 call learned from a push (socket was asleep): ring + show the incoming screen. */
  presentIncoming: (callId: string, callerId: string, media: 'AUDIO' | 'VIDEO') => void
  /** Signals (offer/candidates) that arrived before this side created its WebRTC session. */
  pendingSignals: { kind: string; payload: string }[]
  /** Last connection problem, shown on the call screen. */
  error: string | null
  /** Non-fatal note under the status (e.g. the camera couldn't start; the call goes on with voice). */
  notice: string | null
  /** Captions consent (per speaker, per call): mine and the other person's. */
  myCaptionsConsent: boolean
  peerCaptionsConsent: boolean
  setMyCaptionsConsent: (share: boolean) => Promise<boolean>
  /** A normal phone call took over: this call is on hold (my mic off). peerOnHold: the other person's is. */
  onHold: boolean
  peerOnHold: boolean
  /** Why the call is on hold (TC-128; null when not). */
  holdReason: CallInterruption | null
  /** Audio being taken back after a hold. */
  resuming: boolean
  startOutgoing: (calleeId: string, media: 'AUDIO' | 'VIDEO') => Promise<void>
  /** Internal: the actual dial (startOutgoing wraps it so a double tap can't dial twice). */
  _dialOut: (calleeId: string, media: 'AUDIO' | 'VIDEO') => Promise<void>
  acceptIncoming: () => Promise<void>
  declineIncoming: () => Promise<void>
  hangUp: () => Promise<void>
  toggleMute: () => void
  toggleCamera: () => void
  toggleSpeaker: () => void
  setRoute: (route: AudioRoute) => void
  onFrame: (frame: RealtimeFrame) => void
  reset: () => void
}

// call.ringing can beat the initiate() response over the socket: remember it until the call id is known.
const earlyRinging = new Set<string>()
let statsTimer: ReturnType<typeof setInterval> | null = null
let lastStats: { summary: ReturnType<typeof summarizeStats>; at: number } | null = null
let dialStartedAt = 0
/** A call is being set up (permission prompt, first request): a second tap must not start another. */
let starting = false
/** A screen-share start/stop is in progress (TC-126: no duplicate capture sessions). */
let shareBusy = false
/** How long a dropped call keeps trying to come back before offering Retry / End (TC-140). */
const RECOVERY_WINDOW_MS = 120_000
async function once<T>(fn: () => Promise<T>): Promise<T | undefined> {
  if (starting) return undefined
  starting = true
  try { return await fn() } finally { starting = false }
}
/**
 * Missed-socket-frame safety net: while a call is up, check the server every 10 s. If it says the
 * call is over (we never got "call.ended"), end it here too instead of showing it forever.
 */
let watchTimer: ReturnType<typeof setInterval> | null = null
function startWatch(get: () => CallState) {
  if (watchTimer) return
  watchTimer = setInterval(() => {
    const s = get()
    if (s.phase === 'idle' || s.phase === 'ended') { stopWatch(); return }
    if (s.group?.linkToken) {
      // link calls have no group to poll; the room itself tells us who's there
    } else if (s.group) {
      const g = s.group
      callsApi.groupCurrent(g.groupId).then((c) => {
        const t = get(); if (t.group?.callId !== g.callId) return
        if (!c || c.id !== g.callId || c.state === 'ENDED') t.onFrame({ type: 'call.group-ended', data: { callId: g.callId } } as never)
      }).catch(() => {})
    } else if (s.call) {
      const id = s.call.id
      callsApi.get(id).then((c) => {
        const t = get(); if (t.call?.id !== id) return
        if (c.state === 'ENDED') t.onFrame({ type: 'call.ended', data: { callId: id, reason: c.endReason ?? '' } } as never)
      }).catch(() => {})
    }
  }, 10_000)
}
function stopWatch() { if (watchTimer) { clearInterval(watchTimer); watchTimer = null } }
let connectedAt = 0

export const useCallStore = create<CallState>((set, get) => ({
  phase: 'idle',
  call: null,
  peerId: null,
  media: 'AUDIO',
  alerting: false,
  reconnecting: false,
  recovery: 'none',
  shareInterrupted: false,
  shareHidden: false,
  peerSharePaused: false,
  peerInterrupted: false,
  retryRecovery: () => { void recoverMedia(get, set, true) },
  resumeScreenShare: (again: boolean) => {
    set({ recovery: 'none', shareInterrupted: false })
    if (again && !get().screenSharing) void get().toggleScreenShare()
  },
  endReason: null,
  muted: false,
  cameraOn: true,
  speakerOn: false,
  route: null,
  routes: [],
  quality: null,
  minimized: false,
  connectedAtMs: null,
  setMinimized(v) { if (get().phase === 'incoming' && v) return; set({ minimized: v }) },
  localStreamUrl: null,
  remoteStreamUrl: null,
  session: null,
  lk: null,
  localVideo: null,
  remoteVideo: null,
  remoteJoined: false,
  pendingSignals: [],
  error: null,
  notice: null,
  group: null,
  participantVideos: {},
  myCaptionsConsent: false,
  peerCaptionsConsent: false,
  onHold: false,
  peerOnHold: false,
  holdReason: null,
  resuming: false,
  flipCamera() { void get().lk?.flipCamera() },
  screenSharing: false,
  async toggleScreenShare() {
    const lk = get().lk
    if (!lk || shareBusy) return
    shareBusy = true // a second tap while Android's prompt is up must not start a second capture
    try {
      const on = !get().screenSharing
      // Android 14+ refuses a mediaProjection service before the person has granted capture; LiveKit's
      // own MediaProjectionService (enabled by LiveKitReactNative.setup) starts right AFTER consent there.
      // Ours is only started on older Android, where starting it early is allowed.
      if (on && !(Platform.OS === 'android' && Number(Platform.Version) >= 34)) ExiCalls.startScreenShareService(parNow('par.call.sharing'))
      const r = await lk.setScreenShare(on)
      if (r !== 'on') ExiCalls.stopScreenShareService()
      // 30 Dec (owner screenshot): an earlier "couldn't start" note stayed up while sharing worked - cleared once it's on.
      set(r === 'on' ? { screenSharing: true, notice: null } : { screenSharing: false })
      // TC-126: say why sharing didn't start (never a silent failure).
      if (on && r === 'denied') set({ notice: callNow('share.denied') })
      else if (on && r === 'failed') set({ notice: callNow('share.failed') })
    } finally { shareBusy = false }
  },


  async startGroupCall(groupId, media) {
    if (get().phase !== 'idle') return
    if (refuseDuringPhoneCall(set, null)) return
    await once(async () => {
    if (!(await ensureCallPermissions(media))) { set({ phase: 'ended', error: tNow('call.err.micPermission') }); setTimeout(() => get().reset(), 2500); return }
    if (get().phase !== 'idle') return
    if (refuseDuringPhoneCall(set, null)) return // checked again: the Phone permission may only just have been granted
    if (isOfflineNow()) { set({ phase: 'ended', error: netNow('net.call.offline') }); setTimeout(() => get().reset(), 2500); return }
    callAudio.begin(media, false) // group calls are always LiveKit: LiveKit routes audio
    set({ phase: 'active', media, cameraOn: media === 'VIDEO', error: null, peerId: null, group: { callId: '', groupId, starterId: '', participants: [] } })
    try {
      const r = await callsApi.groupStart(groupId, media)
      set({ group: { callId: r.call.id, groupId, starterId: r.call.startedBy, participants: r.call.participants.filter((p) => p.present).map((p) => p.userId) } })
      startWatch(get)
      const lk = await joinLiveKitWith(r.livekit, media, set, get)
      if (!lk) return
      set({ remoteJoined: true, connectedAtMs: get().connectedAtMs ?? Date.now() })
      void refreshRoutes(get, set)
    } catch (e) {
      // Shown on the call screen (phase 'ended' carries the reason) instead of silently closing.
      get().lk?.close()
      set({ phase: 'ended', lk: null, error: e instanceof Error ? e.message : tNow('call.err.start') })
      setTimeout(() => get().reset(), 2500)
    }
    })
  },

  async joinGroupCall(callId, groupId, media) {
    if (refuseDuringPhoneCall(set, null)) return
    if (!(await ensureCallPermissions(media))) { set({ phase: 'ended', error: tNow('call.err.micPermission') }); setTimeout(() => get().reset(), 2500); return }
    if (refuseDuringPhoneCall(set, null)) return
    if (isOfflineNow()) { set({ phase: 'ended', error: netNow('net.call.offline') }); setTimeout(() => get().reset(), 2500); return }
    callAudio.event('answer')
    callAudio.begin(media, false)
    // 18 Dec (owner: "Unknown caller" for 2 s while joining): it's this group's call from the first frame — the
    // call screen shows the group, not an unknown 1:1 caller, until the server answers.
    set({ phase: 'active', media, cameraOn: media === 'VIDEO', error: null, peerId: null, group: { callId, groupId, starterId: '', participants: [] } })
    try {
      const r = await callsApi.groupJoin(callId)
      set({ group: { callId, groupId, starterId: r.call.startedBy, participants: r.call.participants.filter((p) => p.present).map((p) => p.userId) } })
      startWatch(get)
      const lk = await joinLiveKitWith(r.livekit, media, set, get)
      if (!lk) return
      set({ remoteJoined: true, connectedAtMs: get().connectedAtMs ?? Date.now() })
      void refreshRoutes(get, set)
    } catch (e) {
      // e.g. not a member any more / call full / call already ended: say so on the call screen.
      refreshGroupCallBanner(groupId)
      get().lk?.close()
      set({ phase: 'ended', lk: null, error: e instanceof Error ? e.message : tNow('call.err.join') })
      setTimeout(() => get().reset(), 2500)
    }
  },

  async joinLinkCall(token, media, title) {
    if (get().phase !== 'idle') return
    if (refuseDuringPhoneCall(set, null)) return
    await once(async () => {
    if (!(await ensureCallPermissions(media))) { set({ phase: 'ended', error: tNow('call.err.micPermission') }); setTimeout(() => get().reset(), 2500); return }
    if (get().phase !== 'idle') return
    callAudio.begin(media, false)
    set({ phase: 'active', media, cameraOn: media === 'VIDEO', error: null, peerId: null })
    try {
      const r = await callLinksApi.join(token)
      set({ group: { callId: `link:${r.link.id}`, groupId: '', starterId: r.link.creatorId, participants: [], linkToken: token, title: title || r.link.title || r.link.creatorName } })
      const lk = await joinLiveKitWith(r.access, media, set, get)
      if (!lk) return
      set({ remoteJoined: true, connectedAtMs: get().connectedAtMs ?? Date.now() })
      void refreshRoutes(get, set)
    } catch (e) {
      get().lk?.close()
      set({ phase: 'ended', lk: null, error: e instanceof Error ? e.message : tNow('call.err.join') })
      setTimeout(() => get().reset(), 2500)
    }
    })
  },

  presentIncoming(callId, callerId, media) {
    // Already ringing (socket frame got here first) → nothing; in another call → "busy" for the caller.
    if (!routeIncoming(callId, callerId, media, get, set)) return
    // The push may be stale (caller hung up while we were asleep): confirm the call is still ringing.
    callsApi.get(callId).then((c) => { if (ringingOver(c.state) && get().call?.id === callId && get().phase === 'incoming') get().onFrame({ type: 'call.ended', data: { callId, reason: c.endReason ?? 'CANCELLED' } } as never) }).catch(() => {})
  },

  presentGroupIncoming(callId, groupId, starterId, media) {
    if (get().phase !== 'idle') return
    if (incomingWhile(ExiCalls.phoneCallState()) === 'busy') return // on a phone call: the group call shows in Calls
    callAudio.setRingProfile(ringProfileOf(starterId))
    callAudio.event('incoming')
    set({ phase: 'incoming', minimized: false, media, peerId: starterId, group: { callId, groupId, starterId, participants: [starterId] }, call: null })
  },

  async startOutgoing(calleeId, media) {
    if (get().phase !== 'idle') return
    await once(() => get()._dialOut(calleeId, media))
  },

  async _dialOut(calleeId, media) {
    if (get().phase !== 'idle') return
    if (refuseDuringPhoneCall(set, calleeId)) return
    if (!(await ensureCallPermissions(media))) { set({ phase: 'ended', error: tNow('call.err.micPermission') }); setTimeout(() => get().reset(), 2500); return }
    if (refuseDuringPhoneCall(set, calleeId)) return // checked again once the Phone permission is known
    // No internet: say so at once instead of a call screen that waits for a request that can't go out (TC-09 F).
    if (isOfflineNow()) { set({ phase: 'ended', peerId: calleeId, error: netNow('net.call.offline') }); setTimeout(() => get().reset(), 2500); return }
    dialStartedAt = Date.now()
    let call: CallView
    try { call = await callsApi.initiate(calleeId, media) } catch (e) {
      // 21 Dec (tester row 11): their call privacy refused it — say why, in the app's language, and leave it on
      // screen long enough to read. Other failures as before.
      const refused = privacyRefusal(e)
      const error = refused !== null ? lkNow(callDenialKey(refused)) : e instanceof Error ? e.message : tNow('call.err.start')
      set({ phase: 'ended', peerId: calleeId, error }); setTimeout(() => get().reset(), refused !== null ? 6000 : 2500); return
    }
    if (call.state === 'ENDED') {
      set({ phase: 'ended', call, peerId: calleeId, endReason: call.endReason })
      // Busy / unavailable straight away: keep the end screen up long enough to leave a message.
      setTimeout(() => { if (get().call?.id === call.id) get().reset() }, canLeaveMessage({ outgoing: true, isGroup: false, endReason: call.endReason, connected: false }) ? LEAVE_MESSAGE_SCREEN_MS : 2200)
      return
    }
    const transport = await transportFor()
    callAudio.event('dial')                 // "Calling…": no tone until a callee device is ringing
    callAudio.begin(media, transport === 'p2p')
    const alerting = !!call.alertedAt || earlyRinging.delete(call.id)
    set({ phase: 'outgoing', call, peerId: calleeId, media, alerting, cameraOn: media === 'VIDEO', pendingSignals: [], error: null, endReason: null })
    if (alerting) callAudio.event('remote-alerting')
    startWatch(get)
    // Missed socket frame safety net: keep asking (not just once) whether a callee device is ringing.
    // The callee's phone may only report it seconds later (woken by the push on mobile data).
    pollAlerting(call.id, 0, get, set)
    if (transport === 'livekit') {
      // Join the room now; the callee joins when they accept. Media flows as soon as both are in.
      const lk = await joinLiveKit(call.id, media, set, get).catch(() => null)
      if (lk) void refreshRoutes(get, set)
    } else {
      const session = await createSession(call.id, media, set, get).catch((e: unknown) => { failSetup(call.id, e, set, get); return null })
      if (!session) return
      set({ session })
      startHoldWatch(get, set)
      // P2P: the SDP offer is sent when the callee ACCEPTS (see onFrame).
    }
  },

  async acceptIncoming() {
    callAudio.event('answer') // ringtone off, immediately
    void dismissCallNotifications(get().call?.id)
    const { call, group, media } = get()
    if (group && !call) { await get().joinGroupCall(group.callId, group.groupId, media); return }
    if (!call) return
    if (!(await ensureCallPermissions(call.media))) { set({ error: tNow('call.err.micPermission') }); await callsApi.decline(call.id).catch(() => {}); setTimeout(() => get().reset(), 2500); return }
    const transport = await transportFor()
    callAudio.begin(call.media, transport === 'p2p')
    set({ phase: 'active', media: call.media, cameraOn: call.media === 'VIDEO', error: null })
    try { await callsApi.accept(call.id) } catch (e) {
      set({ phase: 'ended', error: e instanceof Error ? e.message : tNow('call.err.join') }); setTimeout(() => get().reset(), 1500); return
    }
    startWatch(get)
    if (transport === 'livekit') {
      const lk = await joinLiveKit(call.id, call.media, set, get).catch(() => null)
      if (lk) void refreshRoutes(get, set)
    } else {
      // A failure here (camera/mic couldn't open) used to throw away silently: no answer was ever sent
      // and both phones sat on "Connecting…" until the server gave up on the call.
      const session = await createSession(call.id, call.media, set, get).catch((e: unknown) => { failSetup(call.id, e, set, get); return null })
      if (!session) return
      set({ session })
      startHoldWatch(get, set)
      // Replay any signals (offer/candidates) that arrived while we were still ringing.
      const queued = get().pendingSignals; set({ pendingSignals: [] })
      for (const q of queued) await session.onSignal(q.kind, q.payload).catch(() => {})
    }
  },

  async declineIncoming() {
    void dismissCallNotifications(get().call?.id)
    callAudio.stop()
    const { call } = get()
    if (call) await callsApi.decline(call.id).catch(() => {})
    get().reset() // for a group call "decline" just dismisses — the call keeps going for the others
  },

  async hangUp() {
    // 30 Dec (owner: "Call declined" stayed on screen): End on a call that has already ended just closes the screen.
    if (get().phase === 'ended') { get().reset(); return }
    const { call, session, lk, group } = get()
    void sendQualityReport(get)
    stopStats()
    session?.close(); lk?.close()
    callAudio.stop()
    if (group?.linkToken) await callLinksApi.leave(group.linkToken).catch(() => {})
    else if (group) await callsApi.groupLeave(group.callId).catch(() => {})
    else if (call) await callsApi.end(call.id).catch(() => {})
    if (group?.groupId) refreshGroupCallBanner(group.groupId)
    set({ phase: 'ended' })
    setTimeout(() => get().reset(), 400)
  },

  async setMyCaptionsConsent(share) {
    const call = get().call
    if (!call) return false
    try { const v = await callsApi.captionsConsent(call.id, share); set({ myCaptionsConsent: !!v.myCaptionsConsent, peerCaptionsConsent: !!v.peerCaptionsConsent }); return true } catch { return false }
  },

  toggleMute() { const { session, lk, muted, onHold } = get(); if (!onHold) { session?.setMuted(!muted); lk?.setMuted(!muted) } set({ muted: !muted }) },
  async switchToVideo() {
    const { lk, media } = get()
    if (!lk || media === 'VIDEO') return
    if (Platform.OS === 'android') {
      try {
        const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA)
        if (r !== PermissionsAndroid.RESULTS.GRANTED) return
      } catch { return }
    }
    if (get().lk !== lk) return
    cameraRetry = false
    set({ media: 'VIDEO', cameraOn: true, notice: null })
    lk.setCameraEnabled(true)
  },
  toggleCamera() { const { session, lk, cameraOn } = get(); cameraRetry = false; session?.setCameraEnabled(!cameraOn); lk?.setCameraEnabled(!cameraOn); set({ cameraOn: !cameraOn, notice: null }) },
  toggleSpeaker() {
    const { lk, speakerOn, routes } = get()
    const on = !speakerOn
    if (lk) {
      // Off = the best private route that is actually connected (Bluetooth > headset > earpiece).
      const target: AudioRoute = on ? 'speaker' : (['bluetooth', 'headset', 'earpiece'] as AudioRoute[]).find((r) => routes.includes(r)) ?? 'earpiece'
      void lk.setOutput(target); set({ speakerOn: on, route: target })
    } else { callAudio.setSpeaker(on); set({ speakerOn: on }) }
  },
  setRoute(route) {
    const lk = get().lk
    if (lk) { void lk.setOutput(route); set({ route, speakerOn: route === 'speaker' }) }
    else { callAudio.setSpeaker(route === 'speaker'); set({ speakerOn: route === 'speaker' }) }
  },

  onFrame(frame) {
    const type = frame.type
    const d = frame.data as Record<string, string>
    const { call, session } = get()
    if (type === 'call.group-incoming') {
      get().presentGroupIncoming(d.callId, d.groupId, d.starterId, (d.media as 'AUDIO' | 'VIDEO') ?? 'AUDIO')
      return
    }
    if (type === 'call.group-updated' || type === 'call.group-ended') {
      // 18 Dec (owner: "after the call ended it still showed"): the chat's "Group call in progress" banner
      // follows every change at once (it used to wait for its 15-second refresh).
      const gid = (d as { groupId?: string }).groupId
      if (gid) refreshGroupCallBanner(gid)
      const g = get().group
      if (!g || g.callId !== d.callId) return
      if (type === 'call.group-ended') { if (get().phase === 'incoming') get().reset(); else { stopStats(); session?.close(); get().lk?.close(); callAudio.stop(); set({ phase: 'ended' }); setTimeout(() => get().reset(), 600) } return }
      const list = (frame.data as { participants?: string[] }).participants ?? g.participants
      set({ group: { ...g, participants: list } })
      return
    }
    if (type === 'call.incoming') {
      routeIncoming(d.callId, d.callerId, (d.media as 'AUDIO' | 'VIDEO') ?? 'AUDIO', get, set)
    } else if (type === 'call.ringing') {
      if (call?.id === d.callId && get().phase === 'outgoing') { if (!get().alerting) { set({ alerting: true }); callAudio.event('remote-alerting') } }
      else if (!call) earlyRinging.add(d.callId)
    } else if (type === 'call.accepted' && call?.id === d.callId) {
      callAudio.event('remote-answered') // ringback off; "Connecting…" until media flows
      set({ phase: 'active' })
      if (call.outgoing !== false && session) void session.createOffer() // callee is ready: negotiate now
    } else if (type === 'call.signal' && call?.id === d.callId && d.kind === 'hold') {
      // The other person took a normal phone call (or it ended): show / clear "Call On Hold" (TC-128).
      try { const on = parseHold({ t: 'hold', ...JSON.parse(String(d.payload)) }); if (on !== null) set({ peerOnHold: on }) } catch { /* malformed */ }
    } else if (type === 'call.signal' && call?.id === d.callId) {
      if (session) void session.onSignal(d.kind, d.payload)
      else set({ pendingSignals: [...get().pendingSignals, { kind: d.kind, payload: d.payload }] })
    } else if (type === 'call.captions-consent' && call?.id === d.callId) {
      set({ peerCaptionsConsent: d.share === 'true' })
    } else if (type === 'call.ended' && call?.id === d.callId) {
      void sendQualityReport(get)
      stopStats()
      session?.close(); get().lk?.close()
      callAudio.stop()
      const wasIncoming = get().phase === 'incoming'
      if (wasIncoming) {
        // The caller hung up (or another of my phones answered): ringtone, full-screen ringing and the
        // incoming screen all go at once — also the native ringer if a push started it. The Calls tab
        // refreshes (reset) and shows it as missed.
        stopNativeRinging(call.id)
        get().reset()
        return
      }
      const offerMessage = canLeaveMessage({ outgoing: call.outgoing !== false && !wasIncoming, isGroup: !!get().group, endReason: d.reason, connected: !!get().connectedAtMs || get().remoteJoined })
      set({ phase: 'ended', endReason: d.reason ?? null })
      // Tell the caller WHY (declined / busy / no answer) for a moment; incoming screens just close.
      // Unanswered outgoing calls stay longer: the end screen offers "Leave a voice/video message".
      const endedId = call.id
      setTimeout(() => { if (get().call?.id === endedId && get().phase === 'ended') get().reset() }, wasIncoming ? 300 : offerMessage ? LEAVE_MESSAGE_SCREEN_MS : (d.reason && d.reason !== 'COMPLETED' ? 2200 : 600))
    } else if (type === 'call.answered-elsewhere' && call?.id === d.callId) {
      get().reset()
    }
  },

  reset() {
    recoveryRun++
    dropCarriedScreen()
    stopStats()
    stopWatch()
    stopIncomingWatch()
    // Calls tab: the call just finished (or was missed) shows up straight away.
    void queryClient.invalidateQueries({ queryKey: ['calls'] }).catch(() => {})
    void queryClient.invalidateQueries({ queryKey: ['group-calls'] }).catch(() => {})
    stopHoldWatch()
    get().session?.close(); get().lk?.close()
    callAudio.stop()
    lastStats = null; connectedAt = 0
    ExiCalls.stopScreenShareService()
    cameraRetry = false; cameraRetrySub?.remove(); cameraRetrySub = null
    set({ screenSharing: false, phase: 'idle', pendingSignals: [], error: null, notice: null, lk: null, localVideo: null, remoteVideo: null, remoteJoined: false, group: null, participantVideos: {}, call: null, peerId: null, muted: false, cameraOn: true, speakerOn: false, localStreamUrl: null, remoteStreamUrl: null, session: null, alerting: false, reconnecting: false, endReason: null, route: null, routes: [], quality: null, minimized: false, connectedAtMs: null, myCaptionsConsent: false, peerCaptionsConsent: false, onHold: false, peerOnHold: false, holdReason: null, resuming: false, recovery: 'none', shareInterrupted: false, peerInterrupted: false, shareHidden: false, peerSharePaused: false })
  }
}))

type Setter = (p: Partial<CallState>) => void
type Getter = () => CallState

/** Show the incoming screen + ringtone, and tell the server (→ the caller) that this phone is ringing. */
function ringIncoming(callId: string, callerId: string, media: 'AUDIO' | 'VIDEO', set: Setter) {
  // Settings → Privacy → Calls → Silence unknown callers: no ringtone, no incoming screen, no
  // full-screen alert (that one follows phase 'incoming'). The call shows in Calls as "Silenced".
  if (silenceIfUnknown(callId, callerId)) { void dismissCallNotifications(callId); return }
  // On a normal phone call: don't ring; the caller sees "On another call".
  if (incomingWhile(ExiCalls.phoneCallState()) === 'busy') {
    void dismissCallNotifications(callId)
    callsApi.decline(callId, 'BUSY').catch(() => {})
    return
  }
  // The app rings itself (looping ringtone): drop the push / native ringing for this call FIRST (that stops their
  // ringtone synchronously), then start ours — never two ringtones, never ours cut off by a late stop (TC-322).
  void dismissCallNotifications(callId)
  callAudio.setRingProfile(ringProfileOf(callerId))
  callAudio.event('incoming')
  set({
    minimized: false,
    phase: 'incoming',
    call: { id: callId, callerId, calleeId: '', media, screenShare: false, state: 'RINGING', endReason: null, createdAt: new Date().toISOString(), acceptedAt: null, connectedAt: null, endedAt: null, outgoing: false },
    peerId: callerId, media
  })
  reportRinging(callId, 0)
  startIncomingWatch(callId)
}

/**
 * Where an incoming 1:1 call goes. Returns true when it now rings here. In another call (1:1, group,
 * call link) the call is declined as BUSY, so the caller sees "On another call" instead of "Calling…".
 */
function routeIncoming(callId: string, callerId: string, media: 'AUDIO' | 'VIDEO', get: Getter, set: Setter): boolean {
  const s = get()
  const what = incomingDecision({ phase: s.phase, currentCallId: s.call?.id ?? null, incomingCallId: callId })
  if (what === 'ignore') return false
  if (what === 'busy') {
    void dismissCallNotifications(callId)
    callsApi.decline(callId, 'BUSY').catch(() => {})
    return false
  }
  if (what === 'replace') s.reset()
  ringIncoming(callId, callerId, media, set)
  return get().phase === 'incoming' && get().call?.id === callId
}

/** Stop every kind of ringing for this call: native ringer, full-screen call notification, OS banners. */
function stopNativeRinging(callId: string) {
  ExiCalls.stopRinging()
  ExiCalls.cancelIncomingCall(callId)
  void dismissCallNotifications(callId)
}

/**
 * While the incoming screen rings, ask the server every few seconds (and whenever the app comes to the
 * front) whether the call is still ringing. Socket frames are lost while the phone sleeps and the
 * "call.cancelled" push only reaches the app's JS while it is on screen: without this the phone kept
 * ringing after the caller had hung up, until it was declined by hand.
 */
let incomingTimer: ReturnType<typeof setInterval> | null = null
let incomingSub: { remove: () => void } | null = null
let phoneTimer: ReturnType<typeof setInterval> | null = null
function startIncomingWatch(callId: string) {
  stopIncomingWatch()
  const check = () => {
    const s = useCallStore.getState()
    if (s.phase !== 'incoming' || s.call?.id !== callId) { stopIncomingWatch(); return }
    callsApi.get(callId).then((c) => {
      const t = useCallStore.getState()
      if (t.phase !== 'incoming' || t.call?.id !== callId || !ringingOver(c.state)) return
      t.onFrame({ type: 'call.ended', data: { callId, reason: c.endReason ?? 'CANCELLED' } } as never)
    }).catch(() => {})
  }
  incomingTimer = setInterval(check, INCOMING_CHECK_MS)
  incomingSub = AppState.addEventListener('change', (st) => { if (st === 'active') check() })
  // 30 Dec (owner: after a normal phone call the ExiWave ring was still heard): a phone call answered while this
  // rings → stop ringing at once and tell the caller "On another call" (it used to ring on silently underneath).
  phoneTimer = setInterval(() => {
    const s = useCallStore.getState()
    if (s.phase !== 'incoming' || s.call?.id !== callId) return
    if (incomingWhile(ExiCalls.phoneCallState()) !== 'busy') return
    stopIncomingWatch()
    callAudio.stop()
    void dismissCallNotifications(callId)
    callsApi.decline(callId, 'BUSY').catch(() => {})
    s.reset()
  }, 1000)
}
function stopIncomingWatch() {
  if (incomingTimer) { clearInterval(incomingTimer); incomingTimer = null }
  if (phoneTimer) { clearInterval(phoneTimer); phoneTimer = null }
  incomingSub?.remove(); incomingSub = null
}

/** "This phone is ringing" → the caller switches to "Ringing". Retried on network/server errors. */
function reportRinging(callId: string, attempt: number) {
  callsApi.ringing(callId).catch((e: unknown) => {
    const s = useCallStore.getState()
    if (attempt >= RINGING_RETRY_MS.length || s.call?.id !== callId || s.phase !== 'incoming') return
    if (!retryRingingReport((e as ApiError | undefined)?.status ?? null)) return
    setTimeout(() => reportRinging(callId, attempt + 1), RINGING_RETRY_MS[attempt])
  })
}

function pollAlerting(callId: string, n: number, get: Getter, set: Setter) {
  if (n >= ALERT_POLL_MAX) return
  setTimeout(() => {
    const s = get(); if (s.phase !== 'outgoing' || s.alerting || s.call?.id !== callId) return
    callsApi.get(callId).then((c) => {
      const t = get()
      if (alertingFromPoll({ phase: t.phase, alerting: t.alerting, sameCall: t.call?.id === callId, alertedAt: c.alertedAt })) { set({ alerting: true }); callAudio.event('remote-alerting') }
    }).catch(() => {}).finally(() => pollAlerting(callId, n + 1, get, set))
  }, n === 0 ? ALERT_POLL_FIRST_MS : ALERT_POLL_EVERY_MS)
}

/** Media couldn't be set up at all on this phone (P2P): say why and end the call for both. */
function failSetup(callId: string, e: unknown, set: Setter, get: Getter) {
  if (get().call?.id !== callId || get().phase === 'idle') return
  get().session?.close()
  callAudio.stop()
  callsApi.end(callId).catch(() => {})
  set({ phase: 'ended', session: null, error: e instanceof Error && e.message ? e.message : tNow('call.err.start') })
  setTimeout(() => { if (get().call?.id === callId && get().phase === 'ended') get().reset() }, 2500)
}

/**
 * The camera couldn't start on a video call. The call goes on with voice; the screen says so. If
 * ExiWave wasn't on screen (answered from the lock screen / notification: Android blocks the camera
 * for apps in the background) it tries once more as soon as the app comes to the front.
 */
let cameraRetry = false
let cameraRetrySub: { remove: () => void } | null = null
function onCameraFailed(set: Setter, get: Getter) {
  set({ cameraOn: false, notice: qCallNow('qcall.cameraFailed') })
  if (cameraRetry || !get().lk || AppState.currentState === 'active') return
  cameraRetry = true
  cameraRetrySub?.remove()
  cameraRetrySub = AppState.addEventListener('change', (st) => {
    if (st !== 'active') return
    cameraRetrySub?.remove(); cameraRetrySub = null
    const s = get()
    const again = cameraRetry && s.phase === 'active' && s.media === 'VIDEO' && !s.cameraOn && !!s.lk
    cameraRetry = false
    if (!again) return
    set({ cameraOn: true, notice: null })
    s.lk!.setCameraEnabled(true)
  })
}

function onMediaConnected(callId: string, set: Setter, get: Getter) {
  callAudio.event('media-connected')
  if (!connectedAt) { connectedAt = Date.now(); callsApi.connected(callId).catch(() => {}) }
  set({ phase: 'active', reconnecting: false, connectedAtMs: get().connectedAtMs ?? Date.now() })
  startStats(get, set)
}

/** Android ended the capture on its own (TC-126): stop our service, update the button, say so. */
function onScreenShareEnded(set: Setter) {
  ExiCalls.stopScreenShareService()
  set({ screenSharing: false, notice: callNow('share.stopped') })
}

async function createSession(callId: string, media: 'AUDIO' | 'VIDEO', set: Setter, get: Getter): Promise<WebRtcSession> {
  const ice = await callsApi.ice()
  const session = new WebRtcSession(callId, media, ice.iceServers, {
    onLocalStream: (url) => set({ localStreamUrl: url }),
    onRemoteStream: (url) => set({ remoteStreamUrl: url }),
    onConnected: () => onMediaConnected(callId, set, get),
    onReconnecting: (r) => set({ reconnecting: r }),
    onFailed: (reason) => { set({ error: reason, reconnecting: false }) },
    onCameraFailed: () => set({ cameraOn: false, notice: qCallNow('qcall.videoUnavailable') }),
    sendSignal: (kind, payload) => { realtime.signal(callId, kind, payload) }
  })
  await session.start()
  return session
}

/**
 * Android runtime permissions for a call. Without RECORD_AUDIO the audio track silently never gets
 * published — both sides hear nothing while the call looks connected. Ask before dialling/answering.
 */
async function ensureCallPermissions(media: 'AUDIO' | 'VIDEO'): Promise<boolean> {
  if (Platform.OS !== 'android') return true
  const wanted = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, ...(media === 'VIDEO' ? [PermissionsAndroid.PERMISSIONS.CAMERA] : [])]
  // TC-128/129: Android 12+ only tells us about normal phone calls with the Phone permission (call STATE
  // only — never numbers, logs or audio). Asked alongside the microphone; optional: without it ExiWave
  // falls back to the audio mode, which some phones don't report.
  const phone = Number(Platform.Version) >= 31 && !ExiCalls.canReadCallState() ? [PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE] : []
  try {
    const res = await PermissionsAndroid.requestMultiple([...wanted, ...phone])
    return wanted.every((p) => res[p] === PermissionsAndroid.RESULTS.GRANTED)
  } catch { return false }
}

/** Ask the server which media path to use (LiveKit when it's configured there). Cached briefly. */
let transportCache: { v: 'livekit' | 'p2p'; at: number } | null = null
async function transportFor(): Promise<'livekit' | 'p2p'> {
  if (transportCache && Date.now() - transportCache.at < 10 * 60_000) return transportCache.v
  try { const v = (await callsApi.ice()).transport === 'livekit' ? 'livekit' : 'p2p'; transportCache = { v, at: Date.now() }; return v } catch { return 'p2p' }
}

async function refreshRoutes(get: Getter, set: Setter) {
  const lk = get().lk; if (!lk) return
  const routes = await lk.outputs()
  const media = get().media
  const auto: AudioRoute = media === 'VIDEO'
    ? ((['bluetooth', 'headset', 'speaker'] as AudioRoute[]).find((r) => routes.includes(r)) ?? 'speaker')
    : ((['bluetooth', 'headset', 'earpiece'] as AudioRoute[]).find((r) => routes.includes(r)) ?? 'earpiece')
  set({ routes, route: get().route ?? auto, speakerOn: (get().route ?? auto) === 'speaker' })
}

async function joinLiveKitWith(access: { url: string; token: string }, media: 'AUDIO' | 'VIDEO', set: Setter, get: Getter): Promise<LiveKitSession | null> {
  const lk = new LiveKitSession(media, {
    onLocalVideo: (ref) => set({ localVideo: ref }),
    onRemoteVideo: (ref) => onRemoteVideo(ref, set, get),
    onRemoteJoined: () => { callAudio.event('media-connected'); set({ remoteJoined: true, phase: 'active' }) },
    onRemoteLeft: () => {},
    onFailed: (reason) => set({ error: reason }),
    onReconnecting: (r) => set({ reconnecting: r }),
    onParticipantVideo: (identity, ref) => { const pv = { ...get().participantVideos }; if (ref) pv[identity] = ref; else delete pv[identity]; set({ participantVideos: pv }) },
    onParticipants: (ids) => { const g = get().group; if (g) set({ group: { ...g, participants: ids } }) },
    onCameraFailed: () => onCameraFailed(set, get),
    onScreenShareEnded: () => onScreenShareEnded(set),
    // Group and link calls recover the same way as 1:1 calls (TC-140).
    onConnectionLost: (wasSharing, carry) => onConnectionLost(wasSharing, carry, get, set)
  })
  return connectTracked(lk, access, get, set)
}

/**
 * Put the session in the store BEFORE connecting, so hanging up / muting while it connects reaches
 * it (it used to be stored only after connect resolved: hang-up closed nothing and the mic came on
 * after the call screen had gone; mute taps were lost). Returns null if the call ended meanwhile.
 */
async function connectTracked(lk: LiveKitSession, access: { url: string; token: string }, get: Getter, set: Setter): Promise<LiveKitSession | null> {
  if (get().muted) lk.setMuted(true)
  if (!get().cameraOn) lk.setCameraEnabled(false)
  set({ lk })
  startHoldWatch(get, set)
  await lk.connect(access.url, access.token)
  const s = get()
  if (s.lk !== lk || s.phase === 'idle' || s.phase === 'ended') { lk.close(); return null }
  return lk
}

async function joinLiveKit(callId: string, media: 'AUDIO' | 'VIDEO', set: Setter, get: Getter, attempt = 0): Promise<LiveKitSession | null> {
  try {
    const access = await callsApi.livekit(callId)
    const lk = new LiveKitSession(media, {
      onLocalVideo: (ref) => set({ localVideo: ref }),
      onRemoteVideo: (ref) => onRemoteVideo(ref, set, get),
      onRemoteJoined: () => { set({ remoteJoined: true, peerInterrupted: false }); onMediaConnected(callId, set, get) },
      onRemoteLeft: () => set({ remoteJoined: false, peerInterrupted: get().phase === 'active' }),
      onFailed: (reason) => set({ error: reason }),
      onReconnecting: (r) => set({ reconnecting: r }),
      onCameraFailed: () => onCameraFailed(set, get),
      onScreenShareEnded: () => onScreenShareEnded(set),
      onConnectionLost: (wasSharing, carry) => onConnectionLost(wasSharing, carry, get, set),
      onPeerInterrupted: (on) => set({ peerInterrupted: on })
    })
    return await connectTracked(lk, access, get, set)
  } catch (e) {
    // Joining the room failed (network blip while switching to the call): one more try with a fresh
    // token before leaving the person on an error.
    const s = get()
    if (!shouldRetryJoin(attempt, s.phase, s.call?.id === callId)) throw e
    s.lk?.close(); set({ lk: null })
    await new Promise((r) => setTimeout(r, JOIN_RETRY_DELAY_MS))
    const t = get()
    if (!shouldRetryJoin(attempt, t.phase, t.call?.id === callId)) throw e
    set({ error: null })
    return joinLiveKit(callId, media, set, get, attempt + 1)
  }
}

// ---------------------------------------------------------------- media recovery (TC-140)

/**
 * LiveKit retries by itself for a while ("Reconnecting…", screen sharing simply continues when it gets
 * back). If the internet stays away longer, the room drops: the call is NOT ended — we wait for the
 * connection, join the same call's room again with a fresh token (one session at a time) and restore the
 * audio. A screen capture can't survive the drop (Android ends it with the track), so the person is asked
 * to share again (Android's capture prompt again). If rejoining doesn't work in time: Retry or End call.
 */
let recoveryRun = 0
/** A screen capture still running from the session that dropped: published again after rejoining. */
let carriedScreen: StoppableTrack | null = null
function dropCarriedScreen() { try { carriedScreen?.stop() } catch { /* stopped */ } carriedScreen = null }

function onConnectionLost(wasSharing: boolean, carry: StoppableTrack | null, get: Getter, set: Setter) {
  const s = get()
  if (s.phase !== 'active') return
  if (carry) { if (carriedScreen && carriedScreen !== carry) dropCarriedScreen(); carriedScreen = carry }
  // The capture (and its foreground service) keeps running while we reconnect when Android didn't end it.
  else if (wasSharing) ExiCalls.stopScreenShareService()
  set({ reconnecting: true, recovery: 'waiting', screenSharing: false, shareInterrupted: s.shareInterrupted || wasSharing || s.screenSharing })
  void recoverMedia(get, set, false)
}

/** Join the same call's room again with a fresh token — 1:1, group or call link. */
async function rejoin(get: Getter, set: Setter): Promise<LiveKitSession | null> {
  const s = get()
  if (s.group) {
    if (s.group.linkToken) { const r = await callLinksApi.join(s.group.linkToken); return joinLiveKitWith(r.access, s.media, set, get) }
    const r = await callsApi.groupJoin(s.group.callId)
    return joinLiveKitWith(r.livekit, s.media, set, get)
  }
  if (!s.call) return null
  return joinLiveKit(s.call.id, s.media, set, get)
}

function httpStatusOf(e: unknown): number | null {
  const st = (e as { response?: { status?: number }; status?: number | null } | null)
  return st?.response?.status ?? (typeof st?.status === 'number' ? st.status : null)
}

async function recoverMedia(get: Getter, set: Setter, manual: boolean) {
  const run = ++recoveryRun
  const s0 = get()
  const callKey = s0.group?.callId ?? s0.call?.id
  if (!callKey || s0.phase !== 'active') return
  const same = () => run === recoveryRun && get().phase === 'active' && (get().group?.callId ?? get().call?.id) === callKey
  if (manual) set({ recovery: 'waiting', reconnecting: true })
  const deadline = Date.now() + RECOVERY_WINDOW_MS
  // 1. Wait for the internet (the central connectivity manager), without hammering the server.
  while (isOfflineNow() && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1000))
    if (!same()) return
  }
  // 2. Rejoin (fresh token). The old session is closed first — never two media sessions — but the
  //    screen capture is kept for the new one.
  while (Date.now() < deadline) {
    if (!same()) return
    try {
      get().lk?.close(carriedScreen); set({ lk: null })
      const lk = await rejoin(get, set)
      if (run !== recoveryRun) { lk?.close(carriedScreen); return }
      if (!lk) return // the call ended meanwhile
      const st = get()
      if (st.route) await lk.setOutput(st.route).catch(() => {})
      // 3. Screen sharing resumes by itself when the capture survived; otherwise offer "Share again".
      const carried = !!carriedScreen
      let shared = false
      if (carriedScreen) {
        shared = await lk.republishScreen(carriedScreen)
        if (shared) carriedScreen = null
        else { dropCarriedScreen(); ExiCalls.stopScreenShareService() }
      }
      const next = shareAfterRejoin(carried, shared, st.shareInterrupted)
      set({ reconnecting: false, error: null, ...next, shareInterrupted: shared ? false : st.shareInterrupted })
      return
    } catch (e) {
      // The server answered "this call has ended / you can't join it": stop trying, end it here too.
      if (rejoinRefused(httpStatusOf(e))) {
        if (run !== recoveryRun || get().phase !== 'active') return
        dropCarriedScreen(); ExiCalls.stopScreenShareService()
        stopStats(); get().lk?.close(); callAudio.stop()
        set({ phase: 'ended', lk: null, reconnecting: false, recovery: 'none' })
        setTimeout(() => get().reset(), 1500)
        return
      }
      await new Promise((r) => setTimeout(r, 3000))
      while (isOfflineNow() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 1000))
    }
  }
  if (run === recoveryRun && get().phase === 'active') set({ recovery: 'failed', reconnecting: false })
}

// ---------------------------------------------------------------- normal phone calls (hold / busy)

/** Starting an ExiWave call during a normal phone call: say why it can't, don't dial. */
/**
 * TC-129: no ExiWave call (1:1, group, link; start or join) while a normal phone call is on. Nothing is
 * sent to the server (no call is created, nobody is rung) and no call screen opens: just "Phone Call In
 * Progress" with OK, shown once however often the button is tapped.
 */
let phoneAlertOpen = false
/** The chat's "Group call in progress · N" banner (chat/[id].tsx, query ['group', id, 'call']) asks again now. */
function refreshGroupCallBanner(groupId: string) {
  void queryClient.invalidateQueries({ queryKey: ['group', groupId, 'call'] })
}

function refuseDuringPhoneCall(_set: Setter, _peerId: string | null): boolean {
  if (startGate(ExiCalls.phoneCallState(), 'idle') !== 'phone') return false
  if (!phoneAlertOpen) {
    phoneAlertOpen = true
    Alert.alert(callNow('phone.title'), callNow('phone.body'), [{ text: callNow('ok'), onPress: () => { phoneAlertOpen = false } }], { cancelable: true, onDismiss: () => { phoneAlertOpen = false } })
  }
  return true
}

let holdTimer: ReturnType<typeof setInterval> | null = null
let holdLk: LiveKitSession | null = null
let holdUnsub: (() => void) | null = null
/**
 * TC-128: while a call runs, check once a second whether a normal phone call took over (see
 * phoneCallModel.holdAction). Hold = my microphone off AND the other person's voice off on this phone
 * (they were still heard during the SIM call before), the other phone told so it shows "on hold".
 * Resume = the audio session (mode + focus) taken back from the phone app, route, mic and their voice
 * restored, the other phone told. The ExiWave call itself keeps running throughout.
 */
/**
 * TC-341/342: the other person's picture changed. Their screen track going away (they stopped, or Android ended
 * it) says "Screen sharing ended." once; a new or ended screen track forgets an old "paused".
 */
function onRemoteVideo(ref: TrackRef | null, set: Setter, get: Getter) {
  const prev = get().remoteVideo?.source
  const stopped = shareJustStopped(prev, ref?.source) && get().phase === 'active'
  set({ remoteVideo: ref, ...(ref?.source !== prev ? { peerSharePaused: false } : {}), ...(stopped ? { notice: call1201Now('ss.stopped') } : {}) })
}

/**
 * TC-342: while I share, ask the capturer once a second whether the app I chose is on my screen (Android 14+
 * single-app sharing records black while it isn't). A change is shown to me and sent to the other phone.
 */
function watchShareVisibility(s: CallState, set: Setter) {
  const hidden = s.screenSharing && captureHidden(ExiCalls.screenCaptureVisible())
  if (hidden === s.shareHidden) return
  set({ shareHidden: hidden })
  if (s.screenSharing || !hidden) void s.lk?.sendData({ t: 'share-vis', visible: !hidden })
}

function startHoldWatch(get: Getter, set: Setter) {
  const tick = () => {
    const s = get()
    if (s.phase === 'idle' || s.phase === 'ended') return
    if (s.lk && s.lk !== holdLk) {
      holdUnsub?.(); holdLk = s.lk
      holdUnsub = s.lk.addDataListener((_from, p) => {
        const on = parseHold(p); if (on !== null && !get().group) set({ peerOnHold: on })
        const vis = parseShareVis(p); if (vis !== null) set({ peerSharePaused: !vis })
      })
    }
    watchShareVisibility(s, set)
    const action = holdAction(s.onHold, ExiCalls.phoneCallState())
    if (action === 'none') return
    if (action === 'hold') {
      set({ onHold: true, holdReason: 'NORMAL_SIM_CALL' })
      s.lk?.setMuted(true); s.session?.setMuted(true)
      s.lk?.setRemoteAudioSuspended(true); s.session?.setRemoteAudioEnabled(false)
      tellHold(s, true)
      return
    }
    // resume
    set({ onHold: false, holdReason: null, resuming: true })
    void (async () => {
      try { await s.lk?.resumeAudioSession() } catch { /* keep going */ }
      const now = get()
      now.lk?.setRemoteAudioSuspended(false); now.session?.setRemoteAudioEnabled(true)
      now.lk?.setMuted(now.muted); now.session?.setMuted(now.muted)
      if (now.lk && now.route) await now.lk.setOutput(now.route).catch(() => {})
      else if (!now.lk) callAudio.setSpeaker(now.speakerOn)
      tellHold(now, false)
      set({ resuming: false })
    })()
  }
  tick()
  if (!holdTimer) holdTimer = setInterval(tick, 1000)
}
/**
 * Tell the other phone we're on hold / back. LiveKit calls: the room's data channel. 1:1 calls also (and
 * direct P2P calls only) through the server's call signalling ('hold' kind), so the other person sees
 * "Call On Hold" whichever media path the call uses.
 */
function tellHold(s: { lk: LiveKitSession | null; call: CallView | null; group: unknown }, on: boolean) {
  void s.lk?.sendData({ t: 'hold', on })
  if (s.call && !s.group) { try { realtime.signal(s.call.id, 'hold', JSON.stringify({ on })) } catch { /* socket down: data channel covers LiveKit */ } }
}

function stopHoldWatch() {
  if (holdTimer) { clearInterval(holdTimer); holdTimer = null }
  holdUnsub?.(); holdUnsub = null; holdLk = null
}

// ---------------------------------------------------------------- quality metrics (numbers only)

function startStats(get: Getter, set: Setter) {
  if (statsTimer) return
  const tick = async () => {
    const { lk, session } = get()
    const raw = lk ? await lk.audioStats() : session ? await session.audioStats() : []
    if (!raw.length) return
    const prev = lastStats && lastStats.summary.bytes !== null ? { bytes: lastStats.summary.bytes, at: lastStats.at } : null
    const now = Date.now()
    const summary = summarizeStats(raw, prev, now)
    lastStats = { summary, at: now }
    set({ quality: qualityLevel(summary) })
  }
  statsTimer = setInterval(() => { void tick() }, 5000)
}

function stopStats() { if (statsTimer) { clearInterval(statsTimer); statsTimer = null } }

async function sendQualityReport(get: Getter) {
  const { call, lk, session, group } = get()
  if (!call || group || !lastStats) return
  const s = lastStats.summary
  const report: QualityReport = {
    transport: lk ? 'livekit' : 'p2p', codec: s.codec, candidateType: s.candidateType, rttMs: s.rttMs, jitterMs: s.jitterMs,
    packetLossPct: s.packetLossPct, bitrateKbps: s.bitrateKbps, reconnects: lk?.reconnects ?? session?.reconnects ?? 0,
    setupMs: connectedAt && dialStartedAt && call.outgoing ? connectedAt - dialStartedAt : null
  }
  await callsApi.quality(call.id, report).catch(() => {})
}

/** This caller's ring settings from Contact Info → Notifications (row 50, 23 Nov). Lazy: core must not load features at start-up. */
function ringProfileOf(userId: string | null | undefined): { ring: 'default' | 'bundled' | 'none'; vibrate: boolean } | null {
  if (!userId) return null
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { ringFor } = require('../../features/contacts/contactNotify') as typeof import('../../features/contacts/contactNotify')
    return ringFor(userId)
  } catch { return null }
}

// 28 Dec: keep the socket open in the background while a call is on (signalling goes over it).
realtime.setKeepAlive('call', () => useCallStore.getState().phase !== 'idle')

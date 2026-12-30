import { createContext, createElement, useContext, useEffect, useRef, useState } from 'react'
import { useR5T } from '../../core/i18n/extra/r1205'
import { View, Pressable, ActivityIndicator, Modal, ScrollView, Platform, useWindowDimensions, Animated, AppState, Dimensions, PanResponder, Easing, type LayoutChangeEvent } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { PeerAvatar, GroupAvatar } from '../../ui/PhotoAvatar'
import { BRAND, useTheme } from '../../ui/theme'
import { useT1229 } from '../../core/i18n/extra/tester1229'
import { useCallStore } from '../../core/calls/callStore'
import { ExiCalls } from '../../../modules/exi-calls'
import { useParT } from '../../core/i18n/extra/parity'
import { holdBanner } from './phoneCallModel'
import { useCallT } from '../../core/i18n/extra/call1130'
import { useCall1201T } from '../../core/i18n/extra/call1201'
import { shareViewState, fitBox } from './screenShareModel'
import { connectionNotice } from './recoveryModel'
import { useContacts } from '../../hooks/useMe'
import { useQuery } from '@tanstack/react-query'
import { groupsApi } from '../../modules/groups'
import { useAuthStore } from '../../core/auth/authStore'
import { useT, fill } from '../../core/i18n'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useCallerIdentity } from './callerIdentity'
import { useCxT, cxNow, type CxKey } from '../../core/i18n/extra/callx'
import type { AudioRoute, TrackRef } from '../../core/calls/livekitSession'
import { useRouter } from 'expo-router'
import { useR8T } from '../../core/i18n/extra/round8more'
import { CALL_REACTIONS, REACTION_MS, laneOf, riseFrom } from './reactionsModel'
import { create } from 'zustand'
import { useCallReactions, useCallReactionsListener, sendCallData } from './callReactions'
import { canLeaveMessage, composeRoute, type ComposeMode } from './missedCallModel'
import { inPipWindow, mainVideoMode, reactionPath } from './r1116CallModel'
import { miniScreenTarget, runPipAction } from './pipControlsModel'
import { useRCallT } from '../../core/i18n/extra/r1116Call'
import { callLayout, cornerPos, isTap, nearestCorner, previewSize, videoFit, type Area, type Corner } from './videoLayoutModel'
import { VerifiedMark, BADGE_SIZE } from '../verified/VerifiedBadge'
import { Image } from 'react-native'
import { useAvatarMeta } from '../../hooks/useAvatar'
import { useFreshAvatarUri } from '../contacts/avatarFresh'
import { useLkT } from '../../core/i18n/extra/look1221'

// LiveKit's VideoTrack renders a room track (dev build only).
let lkVideoCache: any = null
function lkVideoComp(): any {
  if (lkVideoCache === null) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      lkVideoCache = require('@livekit/react-native').VideoTrack ?? false
    } catch { lkVideoCache = false }
  }
  return lkVideoCache
}
/**
 * zOrder: Android draws each video on its own surface; without an order a small self-preview laid over
 * the full-screen video could end up BEHIND it (a black box). Full screen = 0, floating previews = 1.
 */
function LkVideo({ trackRef, style, mirror, zOrder, fullScreen }: { trackRef: any; style?: any; mirror?: boolean; zOrder?: number; fullScreen?: boolean }) {
  const win = useWindowDimensions()
  const Comp = lkVideoComp()
  if (!Comp) return null
  // A shared screen is shown whole (letterboxed); a camera fills the tile. Full screen (TC-295): a landscape
  // picture on the portrait screen is shown whole too, never stretched or mostly cropped away.
  const objectFit = trackRef?.source === 'screen_share' ? 'contain'
    : fullScreen ? videoFit(trackRef?.publication?.dimensions, win) : 'cover'
  return createElement(Comp, { trackRef, style, mirror, zOrder, objectFit })
}

// RTCView is only present in a dev build with react-native-webrtc; absent in Expo Go.
let RTCViewComp: any = null
function getRtcView() {
  if (RTCViewComp === null) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      RTCViewComp = require('@livekit/react-native-webrtc').RTCView ?? false
    } catch { RTCViewComp = false }
  }
  return RTCViewComp || null
}

function RtcVideo({ url, mirror, style, zOrder }: { url: string; mirror?: boolean; style: any; zOrder?: number }) {
  const Comp = getRtcView()
  if (!Comp) return null
  return createElement(Comp, { streamURL: url, objectFit: 'cover', mirror, style, zOrder })
}

const FILL = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const

/**
 * Are we inside Android's picture-in-picture window? Re-read while a video call runs: the window
 * resize and Android's PiP flag don't always arrive together (the old size test alone missed PiP
 * windows the person had enlarged, and showed the whole call screen squeezed into them).
 */
function usePipMode(enabled: boolean): boolean {
  const win = useWindowDimensions()
  const [nativePip, setNativePip] = useState(false)
  const [appActive, setAppActive] = useState(AppState.currentState === 'active')
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => setAppActive(st === 'active'))
    return () => sub.remove()
  }, [])
  useEffect(() => {
    if (!enabled || Platform.OS !== 'android') return
    const read = () => setNativePip(ExiCalls.isInPip())
    const first = setTimeout(read, 0)
    const id = setInterval(read, 600)
    return () => { clearTimeout(first); clearInterval(id) }
  }, [enabled, win.width, win.height, appActive])
  if (!enabled || Platform.OS !== 'android') return false
  return inPipWindow({ nativePip, appActive, win, screen: Dimensions.get('screen') })
}

/** Full-screen call layer, shown over everything whenever a call is not idle. */
export function CallOverlay() {
  const phase = useCallStore((s) => s.phase)
  const minimized = useCallStore((s) => s.minimized)
  const setMinimized = useCallStore((s) => s.setMinimized)
  const isGroup = useCallStore((s) => !!s.group)
  // Reactions / raised hands ride the LiveKit data channel for as long as the room is up (also while minimised).
  const lk = useCallStore((s) => s.lk)
  const groupPeople = useCallStore((s) => s.group?.participants)
  const peerId = useCallStore((s) => s.peerId)
  const myId = useAuthStore((s) => s.userId)
  const people = groupPeople ? [...groupPeople, myId ?? 'me'] : peerId ? [peerId, myId ?? 'me'] : null
  useCallReactionsListener(lk, people)
  const media = useCallStore((s) => s.media)
  const videoUp = media === 'VIDEO' && (phase === 'active' || phase === 'outgoing')
  const pip = usePipMode(videoUp)
  // A new call starts with my preview top right again (the corner I dragged it to lasts only for this call).
  useEffect(() => { if (phase === 'idle') lastCorner = 'tr' }, [phase])
  // Video calls go into picture-in-picture automatically when you leave the app (Android 12+) — also
  // while the call is minimised inside the app (this used to live in the full call screen only).
  useEffect(() => {
    if (!videoUp) return
    ExiCalls.setAutoPip(true, 9, 16)
    return () => ExiCalls.setAutoPip(false, 9, 16)
  }, [videoUp])
  // 22 Dec: the floating window's Mute / Camera / End buttons show the call's state and act on it.
  const pipMuted = useCallStore((s) => s.muted)
  const pipCamOn = useCallStore((s) => s.cameraOn)
  useEffect(() => {
    if (!videoUp || Platform.OS !== 'android') return
    ExiCalls.setPipControls?.(pipMuted, pipCamOn)
  }, [videoUp, pipMuted, pipCamOn])
  useEffect(() => {
    if (!pip || !ExiCalls.takePipAction) return
    const id = setInterval(() => {
      for (let a = ExiCalls.takePipAction?.(); a; a = ExiCalls.takePipAction?.()) runPipAction(a, useCallStore.getState())
    }, 300)
    return () => clearInterval(id)
  }, [pip])
  if (phase === 'idle') return null
  if (phase === 'incoming') {
    // 30 Dec (owner: phone off → a call showed the chat list for a second before the call): the call screen appears
    // at once (no slide-in), and the app itself is covered with the call's background in case the popup window
    // comes up a moment after the app over the lock screen — the chat list never shows in between.
    return (
      <>
        <View pointerEvents="none" style={[FILL, { zIndex: 5000, elevation: 60 }]}>
          <LinearGradient colors={['#1A1142', '#0B0B22', '#05040F']} style={FILL} />
        </View>
        <Modal visible animationType="none" presentationStyle="fullScreen" onRequestClose={() => {}}>
          <IncomingCall />
        </Modal>
      </>
    )
  }
  // The call keeps running while minimised; a bar on top of the app brings it back. Captions live
  // ABOVE both views, so minimising no longer tears them down (and resets them) mid-call.
  // Android picture-in-picture: the small window shows only the video, filling it (also when the call
  // was minimised inside the app first — the PiP window would otherwise show the chat list).
  const body = pip
    ? <View style={[FILL, { zIndex: 2000, elevation: 40 }]}><PipView /></View>
    : minimized
    ? (media === 'VIDEO' && phase !== 'ended' ? <MiniCallWindow onPress={() => setMinimized(false)} /> : <ReturnToCallBar onPress={() => setMinimized(false)} />)
    : (
      // Android back = minimise (like WhatsApp), never hang up.
      <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setMinimized(true)}>
        <ActiveCall />
      </Modal>
    )
  // 24 Dec (owner): live call captions are removed from the app (1:1 calls no longer run them).
  return body
}

/** Green bar over the app while a call is minimised: who, how long, tap to go back. */
function ReturnToCallBar({ onPress }: { onPress: () => void }) {
  const { phase, peerId, group, alerting, connectedAtMs } = useCallStore()
  const cx = useCxT()
  const tr = useT()
  const insets = useSafeAreaInsets()
  const who = useCallerIdentity(group ? null : peerId)
  const g = useQuery({ queryKey: ['group', group?.groupId], queryFn: () => groupsApi.get(group!.groupId), enabled: !!group?.groupId })
  const elapsed = useElapsed(connectedAtMs)
  const name = group ? (group.title ?? g.data?.name ?? tr('call.groupIncoming')) : who.title
  const status = phase === 'outgoing' ? cx(alerting ? 'cx.ringing' : 'cx.calling') : connectedAtMs ? elapsed : cx('cx.connecting')
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${cx('cx.returnToCall')}: ${name}`}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1000, elevation: 20, backgroundColor: BRAND.green, paddingTop: insets.top + 6, paddingBottom: 8, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Ionicons name="call" size={16} color="#fff" />
      <Txt weight="700" color="#fff" numberOfLines={1} style={{ flex: 1 }}>{cx('cx.returnToCall')} · {name}</Txt>
      <Txt weight="600" color="#fff">{status}</Txt>
    </Pressable>
  )
}

/** Top-left "back to chats": hides the call screen; the call continues. */
function MinimizeButton({ light }: { light?: boolean } = {}) {
  const setMinimized = useCallStore((s) => s.setMinimized)
  const cx = useCxT()
  const insets = useSafeAreaInsets()
  return (
    <Pressable onPress={() => setMinimized(true)} accessibilityRole="button" accessibilityLabel={cx('cx.minimize')} hitSlop={8}
      style={{ position: 'absolute', top: insets.top + 10, left: 12, zIndex: 10, width: 44, height: 44, borderRadius: 22, backgroundColor: light ? 'rgba(20,16,60,0.07)' : 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="chevron-down" size={24} color={light ? '#141A33' : '#fff'} />
    </Pressable>
  )
}

/** mm:ss since media started (kept in the store, so it survives minimising the call screen). */
function useElapsed(startMs: number | null) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!startMs) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [startMs])
  const s = startMs ? Math.max(0, Math.floor((now - startMs) / 1000)) : 0
  const mm = String(Math.floor(s / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return `${mm}:${ss}`
}

function IncomingCall() {
  const media = useCallStore((s) => s.media)
  return media === 'VIDEO' ? <IncomingVideoCall /> : <IncomingVoiceCall />
}

/**
 * 22 Dec (owner image): the call's background is the other person's photo, softly blurred (dark brand
 * gradient when there's no photo). Used by the incoming screens and by voice calls / video calls with no
 * camera showing.
 */
function CallBackdrop({ peerId }: { peerId: string | null }) {
  const meta = useAvatarMeta(peerId)
  const photo = useFreshAvatarUri(peerId, meta)
  return (
    <>
      {photo
        ? <Image source={{ uri: photo }} blurRadius={28} resizeMode="cover" style={FILL} accessibilityIgnoresInvertColors />
        : <LinearGradient colors={['#1A1142', '#0B0B22', '#05040F']} style={FILL} />}
      <LinearGradient colors={['rgba(5,4,15,0.38)', 'rgba(5,4,15,0.18)', 'rgba(5,4,15,0.78)']} style={FILL} />
    </>
  )
}

function IncomingVoiceCall() {
  const { peerId, media, acceptIncoming, declineIncoming, group } = useCallStore()
  const tr = useT()
  const who = useCallerIdentity(peerId)
  const g = useQuery({ queryKey: ['group', group?.groupId], queryFn: () => groupsApi.get(group!.groupId), enabled: !!group?.groupId })
  return (
    <View style={{ flex: 1, backgroundColor: '#05040F' }}>
      <CallBackdrop peerId={group ? null : peerId} />
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'space-between', paddingVertical: 80 }}>
      <View style={{ alignItems: 'center', gap: 12, marginTop: 40, paddingHorizontal: 24 }}>
        {group ? <GroupAvatar groupId={group.groupId} size={120} /> : <PeerAvatar name={who.title} id={peerId ?? 'x'} size={120} />}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '90%' }}>
          <Txt size="xxl" weight="800" color="#fff" numberOfLines={1} style={{ flexShrink: 1 }}>{group ? (group.title ?? g.data?.name ?? tr('call.groupIncoming')) : who.title}</Txt>
          {!group && <VerifiedMark userId={peerId} size={BADGE_SIZE.profile} />}
        </View>
        {!group && !!who.subtitle && <Txt size="sm" color="#94A3B8" numberOfLines={1}>{who.subtitle}</Txt>}
        {group
          ? <Txt color="#CBD5E1">{tr('call.groupIncoming')} · {tr('call.startedBy')} {who.title}</Txt>
          : <Txt color="#CBD5E1">{tr(media === 'VIDEO' ? 'call.incomingVideo' : 'call.incomingVoice')}</Txt>}
      </View>
      {/* 15 Dec (tester TC3): ONE Decline and ONE Accept. The slide-to-answer handle above them was a second call button. */}
      <View style={{ flexDirection: 'row', gap: 80 }}>
        <CallAction icon="call" color="#EF4444" label={tr('call.decline')} rotate onPress={declineIncoming} />
        <CallAction icon="call" color={BRAND.green} label={tr('call.accept')} onPress={acceptIncoming} />
      </View>
    </View>
    </View>
  )
}

/**
 * 21 Dec (tester row 16): an incoming VIDEO call gets its own full-screen look (WhatsApp): the caller's photo fills
 * the screen behind a dark veil, "ExiWave video call" on top, the photo, name and "Incoming video call…", and a red
 * Decline + green Accept (video icon) at the bottom. Voice calls keep the layout above.
 */
function IncomingVideoCall() {
  const { peerId, acceptIncoming, declineIncoming, group } = useCallStore()
  const tr = useT()
  const lk = useLkT()
  const insets = useSafeAreaInsets()
  const who = useCallerIdentity(peerId)
  const g = useQuery({ queryKey: ['group', group?.groupId], queryFn: () => groupsApi.get(group!.groupId), enabled: !!group?.groupId })
  const name = group ? (group.title ?? g.data?.name ?? tr('call.groupIncoming')) : who.title
  return (
    <View style={{ flex: 1, backgroundColor: '#05040F' }}>
      <CallBackdrop peerId={group ? null : peerId} />
      <View style={{ flex: 1, paddingTop: insets.top + 24, paddingBottom: Math.max(insets.bottom + 28, 48), justifyContent: 'space-between' }}>
        <View style={{ alignItems: 'center', gap: 12, paddingHorizontal: 24, marginTop: 64 }}>
          <View style={{ padding: 2, borderRadius: 80, borderWidth: 2, borderColor: 'rgba(255,255,255,0.85)' }}>
            {group ? <GroupAvatar groupId={group.groupId} size={136} /> : <PeerAvatar name={who.title} id={peerId ?? 'x'} size={136} />}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '90%' }}>
            <Txt size="xxl" weight="800" color="#fff" numberOfLines={1} style={[SHADOW, { flexShrink: 1 }]}>{name}</Txt>
            {!group && <VerifiedMark userId={peerId} size={BADGE_SIZE.profile} />}
          </View>
          {!group && !!who.subtitle && <Txt size="sm" color="#E2E8F0" numberOfLines={1} style={SHADOW}>{who.subtitle}</Txt>}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name="videocam" size={18} color="#fff" />
            <Txt color="#fff" style={SHADOW}>{group ? `${tr('call.groupIncoming')} · ${tr('call.startedBy')} ${who.title}` : lk('lk.call.incomingVideo')}</Txt>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Ionicons name="lock-closed" size={11} color="rgba(255,255,255,0.7)" />
            <Txt size="xs" color="rgba(255,255,255,0.7)">{lk('lk.call.e2e')}</Txt>
          </View>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-evenly' }}>
          <CallAction icon="call" color="#EF4444" label={tr('call.decline')} rotate onPress={declineIncoming} />
          <CallAction icon="videocam" color={BRAND.green} label={tr('call.accept')} onPress={acceptIncoming} />
        </View>
      </View>
    </View>
  )
}

const END_REASON: Record<string, CxKey> = { DECLINED: 'cx.declined', BUSY: 'cx.busy', TIMEOUT: 'cx.noAnswer', CANCELLED: 'cx.cancelled', FAILED: 'cx.failed', MAX_DURATION: 'cx.ended', COMPLETED: 'cx.ended' }

function ActiveCall() {
  const group = useCallStore((s) => s.group)
  if (group) return <GroupCallScreen />
  return <OneToOneCall />
}

/** The video to show in a small window (PiP / in-app mini window): the other person's, else mine. */
function useMiniVideo(): { ref: TrackRef | null; url: string | null; mine: boolean } {
  const { remoteVideo, localVideo, participantVideos, group, remoteStreamUrl, localStreamUrl, cameraOn } = useCallStore()
  const firstGroupVideo = group ? Object.values(participantVideos).find(Boolean) ?? null : null
  const remote = group ? firstGroupVideo : remoteVideo
  if (remote) return { ref: remote, url: null, mine: false }
  if (!group && remoteStreamUrl) return { ref: null, url: remoteStreamUrl, mine: false }
  if (cameraOn && localVideo) return { ref: localVideo, url: null, mine: true }
  if (cameraOn && localStreamUrl) return { ref: null, url: localStreamUrl, mine: true }
  return { ref: null, url: null, mine: false }
}

/**
 * 21 Dec (tester row 15): my own camera, small, in the bottom-right corner of the PiP / mini window while the
 * other person's video fills it (WhatsApp). Nothing when the big picture is already mine or my camera is off.
 */
function MiniSelf({ bigIsMine }: { bigIsMine: boolean }) {
  const { lk, localVideo, localStreamUrl, cameraOn, media } = useCallStore()
  if (bigIsMine || media !== 'VIDEO' || !cameraOn) return null
  const ref = lk ? localVideo : null
  const url = lk ? null : localStreamUrl
  if (!ref && !url) return null
  return (
    <View pointerEvents="none" style={{ position: 'absolute', right: 6, bottom: 6, width: '32%', aspectRatio: 3 / 4, borderRadius: 8, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)', backgroundColor: '#1F2937' }}>
      {ref ? <LkVideo trackRef={ref} mirror zOrder={1} style={FILL} /> : <RtcVideo url={url!} mirror zOrder={1} style={FILL} />}
    </View>
  )
}

/** Inside the small picture-in-picture window: only the video, filling the whole window (no controls). */
function PipView() {
  const v = useMiniVideo()
  const peerId = useCallStore((s) => s.peerId)
  const who = useCallerIdentity(peerId)
  return (
    <View style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }}>
      {v.ref ? <LkVideo trackRef={v.ref} mirror={v.mine} style={FILL} />
        : v.url ? <RtcVideo url={v.url} mirror={v.mine} style={FILL} />
        : <PeerAvatar name={who.title} id={peerId ?? 'x'} size={56} />}
      {!!(v.ref || v.url) && <MiniSelf bigIsMine={v.mine} />}
    </View>
  )
}

/**
 * Video call minimised inside the app (WhatsApp): a small floating window with the video filling it.
 * Drag it anywhere (it settles at the nearer side); tap it to go back to the full call screen.
 */
function MiniCallWindow({ onPress }: { onPress: () => void }) {
  const v = useMiniVideo()
  const peerId = useCallStore((s) => s.peerId)
  const group = useCallStore((s) => s.group)
  const who = useCallerIdentity(group ? null : peerId)
  const elapsed = useElapsed(useCallStore((s) => s.connectedAtMs))
  const connected = useCallStore((s) => !!s.connectedAtMs)
  const rc = useRCallT()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const W = 112, H = 168
  const [{ pos, responder }] = useState(() => {
    // `at` = where the window rests; a drag moves it from there, release settles it at the nearer side.
    let at = { x: width - W - 12, y: insets.top + 64 }
    const pos = new Animated.ValueXY(at)
    const responder = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderMove: (_e, g) => pos.setValue({ x: at.x + g.dx, y: at.y + g.dy }),
      onPanResponderRelease: (_e, g) => {
        if (Math.abs(g.dx) < 6 && Math.abs(g.dy) < 6) { pos.setValue(at); onPress(); return }
        const { width: w, height: h } = Dimensions.get('window')
        at = {
          x: at.x + g.dx + W / 2 < w / 2 ? 12 : w - W - 12,
          y: Math.min(Math.max(at.y + g.dy, insets.top + 8), h - H - insets.bottom - 24)
        }
        Animated.spring(pos, { toValue: at, useNativeDriver: false, friction: 7 }).start()
      },
      onPanResponderTerminate: () => pos.setValue(at)
    })
    return { pos, responder }
  })
  return (
    <Animated.View {...responder.panHandlers} accessibilityRole="button" accessibilityLabel={rc('rcall.returnToCall')}
      style={{ position: 'absolute', left: 0, top: 0, transform: pos.getTranslateTransform(), width: W, height: H, zIndex: 1000, elevation: 24, borderRadius: 16, overflow: 'hidden', backgroundColor: '#0A0A17', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' }}>
      {v.ref ? <LkVideo trackRef={v.ref} mirror={v.mine} zOrder={1} style={FILL} />
        : v.url ? <RtcVideo url={v.url} mirror={v.mine} zOrder={1} style={FILL} />
        : <View style={[FILL, { alignItems: 'center', justifyContent: 'center' }]}><PeerAvatar name={who.title} id={peerId ?? 'x'} size={56} /></View>}
      {!!(v.ref || v.url) && <MiniSelf bigIsMine={v.mine} />}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, paddingVertical: 4, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center' }}>
        <Txt size="xs" weight="700" color="#fff">{connected ? elapsed : '…'}</Txt>
      </View>
    </Animated.View>
  )
}

/**
 * Extra call buttons: share screen (conference calls) and Mini screen (video).
 * 21 Dec (tester row 14): "Mini screen" shrinks the call into the small floating window at the top right while you
 * use ExiWave (tap it to come back). Leaving the app (Home / another app) puts the call in Android's floating window.
 * These used to sit in the same row as five other buttons and fell off the right edge of the screen.
 */
function MoreCallActions() {
  const { lk, media, screenSharing, toggleScreenShare, setMinimized } = useCallStore()
  const par = useParT()
  const lkT = useLkT()
  const share = !!lk && Platform.OS === 'android'
  const mini = media === 'VIDEO'
  if (!share && !mini) return null
  return (
    <>
      {share && <CallAction icon={screenSharing ? 'stop-circle-outline' : 'tv-outline'} label={par(screenSharing ? 'par.call.stopShare' : 'par.call.share')} active={screenSharing} onPress={() => void toggleScreenShare()} small />}
      {mini && <CallAction icon="contract-outline" label={lkT('lk.call.mini')} onPress={() => openMiniScreen(setMinimized)} small />}
    </>
  )
}

/**
 * 22 Dec (owner): Mini Screen → Android's floating window over the home screen and other apps, with
 * Mute / Camera / End on it; the in-app small window where that can't be used.
 */
function openMiniScreen(setMinimized: (v: boolean) => void) {
  const target = miniScreenTarget({ android: Platform.OS === 'android', pipSupported: ExiCalls.isPipSupported(), pipAllowed: ExiCalls.pipAllowed() })
  if (target === 'system' && ExiCalls.enterPip(9, 16)) return
  setMinimized(true)
}

/** 21 Dec (tester row 15): Android has picture-in-picture switched off for ExiWave — say so, with a way to turn it on. */
function PipOffNote() {
  const lkT = useLkT()
  const [off, setOff] = useState(false)
  useEffect(() => {
    if (Platform.OS !== 'android' || !ExiCalls.isPipSupported()) return
    const read = () => setOff(!ExiCalls.pipAllowed())
    read()
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') read() })
    return () => sub.remove()
  }, [])
  if (!off) return null
  return (
    <Pressable onPress={() => { ExiCalls.openPipSettings() }} accessibilityRole="button"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8, marginHorizontal: 24 }}>
      <Ionicons name="contract-outline" size={16} color="#FBBF24" />
      <Txt size="xs" color="#FDE68A" style={{ flexShrink: 1 }}>{lkT('lk.call.pipOff')}</Txt>
      <Txt size="xs" weight="800" color="#FBBF24">{lkT('lk.call.pipOn')}</Txt>
    </Pressable>
  )
}

const ROUTE_ICON: Record<AudioRoute, keyof typeof Ionicons.glyphMap> = { earpiece: 'phone-portrait-outline', speaker: 'volume-high', headset: 'headset', bluetooth: 'bluetooth' }
const GRADIENT = ['#0B0B22', '#1A1142', '#0A0A17'] as const
const SHADOW = { textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 8 } as const
/**
 * 30 Dec (owner: "group calls ui is not updated yet, voice and video calls as well"; "when screen is shared ui is
 * changing"): every call screen uses the approved voice-call look — the app's Light / Dark colours and round
 * buttons with a label. Over a full-screen video the buttons stay dark glass so they read on any picture.
 */
type CallSurface = 'theme' | 'video'
const CallSurfaceContext = createContext<CallSurface>('video')
function useCallLook(surface: CallSurface) {
  const th = useTheme()
  const light = !th.dark && surface === 'theme'
  return {
    light,
    fg: surface === 'video' ? '#fff' : th.colors.text,
    sub: surface === 'video' ? '#CBD5E1' : th.colors.textMuted,
    gradient: (light ? ['#EAE4FF', '#F6F3FF', '#FFFFFF'] : ['#1A1142', '#0B0B22', '#05040F']) as unknown as readonly [string, string, string],
    tileBg: light ? 'rgba(20,16,60,0.06)' : 'rgba(255,255,255,0.06)',
    chipBg: light ? 'rgba(20,16,60,0.06)' : 'rgba(255,255,255,0.12)'
  }
}
/** A shared screen's own box: between the header and the controls, never under them. */
/** The middle region of the screen-share layout: everything between the header and the controls (TC-341). */
const SHARE_AREA = { flex: 1, marginHorizontal: 8, marginTop: 8, marginBottom: 10, alignItems: 'center', justifyContent: 'center' } as const

/**
 * TC-341: the other person's shared screen in its own region between the header and the controls. The box
 * takes exactly the shared screen's shape (fit-centre: whole picture, never cropped or stretched, portrait or
 * landscape) and re-fits when the area or the shared screen changes size. Its state is said on it:
 * Connecting (no picture described yet) · Paused (their phone says the app they share is off their screen —
 * Android records black then, TC-342) · Reconnecting (connection interrupted). Never a fake picture.
 */
function ShareStage({ trackRef, who, name }: { trackRef: TrackRef; who: string | null; name: string }) {
  const c = useCall1201T()
  const [area, setArea] = useState({ width: 0, height: 0 })
  const peerPaused = useCallStore((s) => s.peerSharePaused)
  const reconnecting = useCallStore((s) => s.reconnecting)
  const peerInterrupted = useCallStore((s) => s.peerInterrupted)
  const dims = (trackRef.publication as { dimensions?: { width: number; height: number } } | undefined)?.dimensions ?? null
  const view = shareViewState({ hasSize: !!dims, peerPaused, reconnecting, peerInterrupted })
  const box = fitBox(area, dims)
  const first = name.split(' ')[0]
  return (
    <View style={SHARE_AREA} onLayout={(e: LayoutChangeEvent) => { const { width, height } = e.nativeEvent.layout; setArea((a) => (a.width === width && a.height === height ? a : { width, height })) }}>
      {area.width > 0 && (
        <View style={{ width: box.width, height: box.height, borderRadius: 14, overflow: 'hidden', backgroundColor: '#000' }}>
          <LkVideo trackRef={trackRef} zOrder={0} style={FILL} />
          {view !== 'active' && (
            <View accessibilityLiveRegion="polite" style={[FILL, { alignItems: 'center', justifyContent: 'center', gap: 10, padding: 20, backgroundColor: 'rgba(10,10,23,0.82)' }]}>
              {view === 'paused' ? <Ionicons name="pause-circle" size={40} color="#FBBF24" /> : <ActivityIndicator color="#CBD5E1" />}
              <Txt weight="700" color="#fff" style={{ textAlign: 'center' }}>
                {view === 'connecting' ? c('ss.connecting', { name: first }) : view === 'paused' ? c('ss.paused') : c('ss.reconnecting')}
              </Txt>
              {view !== 'connecting' && <Txt size="sm" color="#CBD5E1" style={{ textAlign: 'center' }}>{view === 'paused' ? c('ss.pausedBody', { name: first }) : c('ss.reconnectingBody')}</Txt>}
            </View>
          )}
          {!!who && <TileReactions who={who} />}
        </View>
      )}
    </View>
  )
}

/** TC-341: "{name} is sharing their screen · Live / Paused / Connecting / Reconnecting" in the top region. */
function ShareChip({ trackRef, name }: { trackRef: TrackRef; name: string }) {
  const c = useCall1201T()
  const peerPaused = useCallStore((s) => s.peerSharePaused)
  const reconnecting = useCallStore((s) => s.reconnecting)
  const peerInterrupted = useCallStore((s) => s.peerInterrupted)
  const dims = (trackRef.publication as { dimensions?: unknown } | undefined)?.dimensions
  const view = shareViewState({ hasSize: !!dims, peerPaused, reconnecting, peerInterrupted })
  const color = view === 'active' ? '#22C55E' : view === 'paused' ? '#FBBF24' : '#94A3B8'
  const label = view === 'active' ? c('ss.live') : view === 'paused' ? c('ss.paused') : view === 'connecting' ? '…' : c('ss.reconnecting')
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(14,165,233,0.18)', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6, maxWidth: '100%' }}>
      <Ionicons name="tv-outline" size={16} color="#7DD3FC" />
      <Txt size="xs" color="#7DD3FC" numberOfLines={1} style={{ flexShrink: 1 }}>{c('ss.sharing', { name: name.split(' ')[0] })}</Txt>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />
      <Txt size="xs" weight="700" color={color}>{label}</Txt>
    </View>
  )
}

/**
 * TC-293: my own camera, small and rounded, floating over the other person's full-screen video (zOrder 1) —
 * top right by default, draggable to any corner (it settles in the nearest one). Tap = switch camera.
 * The renderer is keyed to the capture (`rev`), so a camera turned back on, switched, or re-published after a
 * reconnect gets a fresh renderer instead of one still bound to the stopped capture (the black preview).
 * No `elevation` on it: on Android an elevated parent can hide the video surface. My reactions rise from it.
 */
function SelfPreview({ trackRef, url, who, small, top = 12, bottom = 12 }: { trackRef: TrackRef | null; url?: string | null; who: string; small?: boolean; top?: number; bottom?: number }) {
  const [area, setArea] = useState<{ w: number; h: number } | null>(null)
  return (
    <View pointerEvents="box-none" style={FILL} onLayout={(e) => { const { width, height } = e.nativeEvent.layout; setArea((a) => (a && a.w === width && a.h === height ? a : { w: width, h: height })) }}>
      {area && <FloatingSelf key={`${area.w}x${area.h}:${small ? 's' : 'n'}`} area={{ ...area, top, bottom, margin: 12 }} trackRef={trackRef} url={url} who={who} small={!!small} />}
    </View>
  )
}

/** Where I last put my preview: kept across minimise → maximise (TC-295) and layout changes within the call. */
let lastCorner: Corner = 'tr'

function FloatingSelf({ area, trackRef, url, who, small }: { area: Area; trackRef: TrackRef | null; url?: string | null; who: string; small: boolean }) {
  const flipCamera = useCallStore((s) => s.flipCamera)
  const rc = useRCallT()
  const box = previewSize(area.w, small)
  const [{ pos, responder }] = useState(() => {
    let at = cornerPos(lastCorner, box, area)
    const pos = new Animated.ValueXY(at)
    const responder = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderMove: (_e, g) => pos.setValue({ x: at.x + g.dx, y: at.y + g.dy }),
      onPanResponderRelease: (_e, g) => {
        if (isTap(g.dx, g.dy)) { pos.setValue(at); void flipCamera(); return }
        lastCorner = nearestCorner(at.x + g.dx, at.y + g.dy, box, area)
        at = cornerPos(lastCorner, box, area)
        Animated.spring(pos, { toValue: at, useNativeDriver: false, friction: 7 }).start()
      },
      onPanResponderTerminate: () => pos.setValue(at)
    })
    return { pos, responder }
  })
  const key = trackRef ? `${trackRef.publication?.trackSid ?? 'cam'}:${trackRef.rev ?? 0}` : url ?? 'none'
  return (
    <Animated.View {...responder.panHandlers} accessibilityRole="button" accessibilityLabel={rc('rcall.flipSelf')}
      style={{ position: 'absolute', left: 0, top: 0, width: box.w, height: box.h, zIndex: 5, transform: pos.getTranslateTransform(),
        shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } }}>
      <View style={{ flex: 1, borderRadius: 16, overflow: 'hidden', backgroundColor: '#1F2937', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.35)', alignItems: 'center', justifyContent: 'center' }}>
        {/* Shown until the camera's first frame covers it (and if the camera can't deliver). */}
        <Ionicons name="person" size={box.w * 0.36} color="rgba(255,255,255,0.35)" />
        {trackRef ? <LkVideo key={key} trackRef={trackRef} mirror zOrder={1} style={FILL} /> : url ? <RtcVideo key={key} url={url} mirror zOrder={1} style={FILL} /> : null}
      </View>
      <TileReactions who={who} />
    </Animated.View>
  )
}

/** A big avatar whose reactions start at its centre and rise above it (voice calls, camera off). */
/**
 * TC-343: where the avatar's centre is on screen (and whose reactions rise from it), so the reactions can be
 * drawn in a layer above the whole call screen — never clipped by a parent, never hidden under the name / status
 * text, and never moved when other reactions finish.
 */
const useAvatarAnchor = create<{ anchor: { x: number; y: number } | null; who: string | null; me: string | null }>(() => ({ anchor: null, who: null, me: null }))

function AvatarWithReactions({ name, id, size, who, me }: { name: string; id: string; size: number; who: string; me?: string }) {
  const hand = useCallReactions((s) => !!s.hands[who])
  const ref = useRef<View>(null)
  const win = useWindowDimensions()
  const measure = () => {
    ref.current?.measureInWindow((x, y, w, h) => {
      if (!(w > 0 && h > 0)) return
      const cur = useAvatarAnchor.getState()
      const ax = x + w / 2, ay = y + h / 2
      if (cur.anchor?.x === ax && cur.anchor?.y === ay && cur.who === who && cur.me === (me ?? null)) return
      useAvatarAnchor.setState({ anchor: { x: ax, y: ay }, who, me: me ?? null })
    })
  }
  // Re-measure when the screen turns / resizes; forget the anchor when the avatar goes away.
  useEffect(() => { const id = setTimeout(measure, 50); return () => clearTimeout(id) }, [win.width, win.height, who, me]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => useAvatarAnchor.setState({ anchor: null, who: null, me: null }), [])
  return (
    <View ref={ref} onLayout={measure} style={{ width: size, height: size }}>
      <PeerAvatar name={name} id={id} size={size} />
      {hand && <HandBadge style={{ position: 'absolute', top: 0, right: 0 }} />}
    </View>
  )
}

/**
 * TC-343: the reactions of a voice call (👍 ❤️ 😂 😮 👏 🎉, mine and theirs) rise from the centre of the avatar:
 * they appear there, float up with a slight sideways drift, grow then settle, and fade out — stopping below the
 * status bar. Drawn as the call screen's top layer (place it last); the controls are below the avatar, so a rising
 * emoji never crosses them. Touches pass through.
 */
function AvatarReactionLayer() {
  const { anchor, who, me } = useAvatarAnchor()
  const floating = useCallReactions((s) => s.floating)
  const insets = useSafeAreaInsets()
  const ref = useRef<View>(null)
  const [origin, setOrigin] = useState({ x: 0, y: 0 })
  const onLayout = () => ref.current?.measureInWindow((x, y) => setOrigin((o) => (o.x === x && o.y === y ? o : { x, y })))
  const list = anchor ? floating.filter((f) => f.from === who || (!!me && f.from === me)) : []
  const ax = anchor ? anchor.x - origin.x : 0
  const ay = anchor ? anchor.y - origin.y : 0
  const travel = riseFrom(ay, insets.top + 8)
  return (
    <View ref={ref} pointerEvents="none" style={FILL} onLayout={onLayout}>
      {list.map((f) => <RisingEmoji key={f.id} emoji={f.emoji} x={ax} y={ay} lane={laneOf(f.id)} travel={travel} />)}
    </View>
  )
}

function RisingEmoji({ emoji, x, y, lane, travel }: { emoji: string; x: number; y: number; lane: number; travel: number }) {
  const [v] = useState(() => new Animated.Value(0))
  useEffect(() => {
    const a = Animated.timing(v, { toValue: 1, duration: REACTION_MS - 150, easing: Easing.out(Easing.cubic), useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [v])
  const drift = lane * 26
  return (
    <Animated.View style={{
      position: 'absolute', left: x - 24, top: y - 24, width: 48, height: 48, alignItems: 'center', justifyContent: 'center',
      opacity: v.interpolate({ inputRange: [0, 0.06, 0.62, 1], outputRange: [0, 1, 1, 0] }),
      transform: [
        { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -travel] }) },
        { translateX: v.interpolate({ inputRange: [0, 0.35, 0.7, 1], outputRange: [0, drift * 0.6, drift * 1.1, drift] }) },
        { scale: v.interpolate({ inputRange: [0, 0.12, 0.3, 1], outputRange: [0.4, 1.3, 1.05, 0.9] }) }
      ]
    }}>
      {/* Fixed line height: Android otherwise clips the top of large emoji. */}
      <Txt style={{ fontSize: 32, lineHeight: 42, textAlign: 'center', includeFontPadding: false }}>{emoji}</Txt>
    </Animated.View>
  )
}

function GroupCallScreen() {
  const groupInsets = useSafeAreaInsets()
  const { phase, media, muted, cameraOn, speakerOn, toggleMute, toggleCamera, toggleSpeaker, hangUp, error, group, participantVideos, localVideo, flipCamera, lk, routes, route, setRoute } = useCallStore()
  const cx = useCxT()
  const rc = useRCallT()
  const [routeSheet, setRouteSheet] = useState(false)
  const multiRoute = !!lk && routes.some((r) => r === 'bluetooth' || r === 'headset')
  const { nameOf } = useContacts()
  const tr = useT()
  const myId = useAuthStore((s) => s.userId)
  const g = useQuery({ queryKey: ['group', group?.groupId], queryFn: () => groupsApi.get(group!.groupId), enabled: !!group?.groupId })
  const elapsed = useElapsed(useCallStore((st) => st.connectedAtMs))
  const groupOnHold = useCallStore((st) => st.onHold)
  const groupNotice = useCallStore((st) => st.notice)
  // TC-293: two people (a call link, or a group call with one other person) — and a link call still waiting for
  // the other person — use the 1:1 video layout: their video full screen, mine floating. Tiles from three people.
  const layout = callLayout(group?.participants ?? [], myId)
  const others = layout.kind === 'tiles' ? layout.others : layout.other ? [layout.other] : []
  const me = myId ?? 'me'
  const tiles = [...others, me]
  const cols = tiles.length <= 2 ? 1 : 2
  const oneToOne = layout.kind === 'oneToOne'
  const other = layout.kind === 'oneToOne' ? layout.other : null
  const main = other ? participantVideos[other] ?? null : null
  const mode = other ? mainVideoMode(main?.source) : 'none'
  const selfRef = media === 'VIDEO' && cameraOn ? localVideo : null
  // 30 Dec: the approved call look (theme colours) unless a video fills the screen.
  const surface: CallSurface = mode === 'fill' ? 'video' : 'theme'
  const look = useCallLook(surface)
  return (
    <CallSurfaceContext.Provider value={surface}>
    <View style={{ flex: 1, backgroundColor: '#0A0A17' }}>
      {mode === 'fill' && main ? <LkVideo trackRef={main} zOrder={0} style={FILL} fullScreen /> : <LinearGradient colors={look.gradient} style={FILL} />}
      <MinimizeButton light={look.light} />
      <View style={{ paddingTop: 54, paddingHorizontal: 64, alignItems: 'center', gap: 4 }}>
        <Txt size="xl" weight="800" color={look.fg} numberOfLines={1} style={mode === 'fill' ? SHADOW : undefined}>{group?.title ?? g.data?.name ?? tr('call.groupIncoming')}</Txt>
        <Txt color={look.sub} size="sm" style={mode === 'fill' ? SHADOW : undefined}>{error ? error : phase === 'ended' ? tr('call.ended') : `${elapsed} · ${others.length + 1} ${tr('call.inCall')}`}</Txt>
        {groupOnHold && phase === 'active' && <Txt size="xs" weight="700" color="#FBBF24">{cxNow('cx.onHoldMe')}</Txt>}
        {!!groupNotice && phase === 'active' && <Txt size="xs" color="#FBBF24" style={{ textAlign: 'center' }}>{groupNotice}</Txt>}
      </View>
      {oneToOne ? (
        <View style={{ flex: 1 }}>
          {mode === 'none' && other && (
            // Their camera is off or not there yet: their photo instead of a black area.
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
              <AvatarWithReactions name={nameOf(other)} id={other} size={120} who={other} me={selfRef ? undefined : me} />
              <Txt size="lg" weight="700" color={look.fg} numberOfLines={1}>{nameOf(other)}</Txt>
              {media === 'VIDEO' && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Ionicons name="videocam-off-outline" size={14} color="#94A3B8" /><Txt size="xs" color="#94A3B8">{rc('rcall.cameraOff')}</Txt></View>}
            </View>
          )}
          {!other && (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
              <ActivityIndicator color={look.sub} />
              <Txt size="sm" color={look.sub}>{rc('rcall.waiting')}</Txt>
            </View>
          )}
          {mode === 'boxed' && main && <ShareStage trackRef={main} who={other} name={other ? nameOf(other) : ''} />}
          {mode === 'fill' && other && <TileReactions who={other} />}
          {mode !== 'none' && !selfRef && <TileReactions who={me} hand={false} lane={2} />}
          {selfRef && <SelfPreview trackRef={selfRef} who={me} small={mode === 'boxed'} />}
        </View>
      ) : (
        <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', padding: 10, gap: 10, alignContent: 'center', justifyContent: 'center' }}>
          {tiles.map((id) => {
            const mine = id === me
            const ref = mine ? selfRef : participantVideos[id]
            const label = mine ? tr('call.you') : nameOf(id)
            return (
              <View key={id} style={{ width: cols === 1 ? '100%' : '48%', height: tiles.length <= 4 ? '48%' : '31%', borderRadius: 18, overflow: 'hidden', backgroundColor: look.tileBg, borderWidth: 1, borderColor: look.light ? 'rgba(91,33,182,0.12)' : 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' }}>
                {ref ? <LkVideo trackRef={ref} mirror={mine} style={FILL} /> : <PeerAvatar name={label} id={id} size={72} />}
                <View style={{ position: 'absolute', left: 10, bottom: 8, backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                  <Txt size="xs" color="#fff" weight="600">{label}</Txt>
                </View>
                <TileReactions who={id} />
              </View>
            )
          })}
        </View>
      )}
      <View style={{ paddingBottom: Math.max(groupInsets.bottom + 16, 32), gap: mode === 'boxed' ? 18 : 26 }}>
        {phase === 'active' && <ReactionBar />}
        <View style={{ flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: 24 }}>
          <CallAction icon={muted ? 'mic-off' : 'mic'} label={tr('call.mute')} active={muted} onPress={toggleMute} small />
          {media === 'VIDEO' && <CallAction icon={cameraOn ? 'videocam' : 'videocam-off'} label={tr('call.video')} active={!cameraOn} onPress={toggleCamera} small />}
          {media === 'VIDEO' && <CallAction icon="camera-reverse" label={tr('call.flip')} onPress={flipCamera} small />}
          {multiRoute
            ? <CallAction icon={ROUTE_ICON[route ?? (speakerOn ? 'speaker' : 'earpiece')]} label={cx('cx.audio')} active={route === 'speaker'} onPress={() => setRouteSheet(true)} small />
            : <CallAction icon="volume-high" label={tr('call.speaker')} active={speakerOn} onPress={toggleSpeaker} small />}
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'center', paddingHorizontal: 16 }}>
          <CallAction icon="call" color="#EF4444" label={tr('call.leave')} rotate onPress={hangUp} />
          <MoreCallActions />
        </View>
      </View>
      <RouteSheet visible={routeSheet} routes={routes} current={route} onPick={(r) => { setRoute(r); setRouteSheet(false) }} onClose={() => setRouteSheet(false)} />
      <AvatarReactionLayer />
    </View>
    </CallSurfaceContext.Provider>
  )
}

function OneToOneCall() {
  const { phase, peerId, media, muted, cameraOn, speakerOn, localStreamUrl, remoteStreamUrl, toggleMute, toggleCamera, toggleSpeaker, hangUp, error, lk, localVideo, remoteVideo, remoteJoined, alerting, reconnecting, endReason, quality, routes, route, setRoute, flipCamera } = useCallStore()
  const tr = useT()
  const cx = useCxT()
  const who = useCallerIdentity(peerId)
  const name = who.title
  const connected = lk ? remoteJoined : !!remoteStreamUrl
  const elapsed = useElapsed(useCallStore((st) => st.connectedAtMs))
  // "Connected"/timer only once media actually flows; ringback state comes from the server's alerting event.
  const status = error ? error
    : phase === 'ended' ? cx(END_REASON[endReason ?? ''] ?? 'cx.ended')
    : phase === 'outgoing' ? cx(alerting ? 'cx.ringing' : 'cx.calling')
    : reconnecting ? cx('cx.reconnecting')
    : phase === 'active' && !connected ? cx('cx.connecting')
    : elapsed
  // LiveKit calls show the other person's video whenever there is one, so a screen they share
  // during a VOICE call is visible too (it used to be hidden because the call was "audio").
  // A camera fills the screen behind the controls; a shared screen gets its own box above them.
  const mode = lk ? mainVideoMode(remoteVideo?.source) : media === 'VIDEO' && remoteStreamUrl ? 'fill' : 'none'
  const selfVisible = media === 'VIDEO' && cameraOn && (lk ? !!localVideo : !!localStreamUrl)
  const insets = useSafeAreaInsets()
  const screenSharing = useCallStore((s) => s.screenSharing)
  const shareHidden = useCallStore((s) => s.shareHidden)
  const c1201 = useCall1201T()
  const hold = holdBanner(useCallStore((s) => s.onHold), useCallStore((s) => s.peerOnHold))
  const resuming = useCallStore((s) => s.resuming)
  const c1130 = useCallT()
  const notice = useCallStore((s) => s.notice)
  const [routeSheet, setRouteSheet] = useState(false)
  const multiRoute = !!lk && routes.some((r) => r === 'bluetooth' || r === 'headset')
  const myId = useAuthStore((s) => s.userId) ?? 'me'
  const isOutgoing = useCallStore((s) => s.call?.outgoing !== false)
  const connectedOnce = useCallStore((s) => !!s.connectedAtMs)
  const offerMessage = phase === 'ended' && !error && !!peerId && canLeaveMessage({ outgoing: isOutgoing, isGroup: false, endReason, connected: connectedOnce || remoteJoined })
  const boxed = mode === 'boxed'
  const overVideo = mode === 'fill' ? SHADOW : undefined
  // 30 Dec: the approved call look (theme colours) unless a video fills the screen.
  const surface: CallSurface = mode === 'fill' ? 'video' : 'theme'
  const look = useCallLook(surface)

  // 29 Dec (tester rows 52–53): a voice call (no video showing) has its own screen in the app's theme.
  // 30 Dec (owner: "when screen is shared ui is changing"): it stays that screen when the other person shares their
  // screen — the shared screen takes the photo's place.
  if (media !== 'VIDEO' && (mode === 'none' || (boxed && !!remoteVideo))) {
    return <VoiceCallScreen name={name} subtitle={who.subtitle} status={status} peerId={peerId} myId={myId} connected={connected} offerMessage={offerMessage}
      routeSheet={routeSheet} setRouteSheet={setRouteSheet} multiRoute={multiRoute} share={boxed ? remoteVideo : null} />
  }

  return (
    <CallSurfaceContext.Provider value={surface}>
    <View style={{ flex: 1, backgroundColor: '#0A0A17' }}>
      {mode === 'fill'
        ? (lk && remoteVideo
            ? <LkVideo trackRef={remoteVideo} zOrder={0} style={FILL} fullScreen />
            : <RtcVideo url={remoteStreamUrl!} zOrder={0} style={FILL} />)
        : <LinearGradient colors={look.gradient} style={FILL} />}

      <MinimizeButton light={look.light} />

      {/* Call area between the top and the controls */}
      <View style={{ flex: 1 }}>
        {/* Header name + status */}
        <View style={mode === 'none'
          ? { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 24 }
          : { alignItems: 'center', paddingTop: boxed ? insets.top + 14 : Math.max(60, insets.top + 16), gap: boxed ? 4 : 10, paddingHorizontal: 64 }}>
          {mode === 'none' && <AvatarWithReactions name={name} id={peerId ?? 'x'} size={140} who={peerId ?? 'x'} me={myId} />}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '90%' }}>
            <Txt size={boxed ? 'lg' : 'xxl'} weight="800" color={look.fg} numberOfLines={1} style={[overVideo, { flexShrink: 1 }]}>{name}</Txt>
            <VerifiedMark userId={peerId} size={boxed ? BADGE_SIZE.header : BADGE_SIZE.profile} />
          </View>
          {!boxed && !!who.subtitle && <Txt size="sm" color={look.sub} numberOfLines={1}>{who.subtitle}</Txt>}
          <Txt color={look.sub} size={boxed ? 'sm' : undefined} style={overVideo}>{status}</Txt>
          {!!notice && phase === 'active' && <Txt size="xs" color="#FBBF24" style={{ textAlign: 'center' }}>{notice}</Txt>}
          {phase === 'active' && connected && (quality === 'weak' || quality === 'poor') && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="cellular" size={13} color="#F59E0B" />
              <Txt size="xs" color="#F59E0B">{cx(quality === 'poor' ? 'cx.poor' : 'cx.weak')}</Txt>
            </View>
          )}
          {phase === 'active' && !boxed && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="lock-closed" size={13} color={look.sub} />
              <Txt size="xs" color={look.sub} style={overVideo}>{tr(lk ? 'call.encLiveKit' : 'call.encDtls')}</Txt>
            </View>
          )}
          {!!hold && phase === 'active' && (
            // TC-128: a clear "Call On Hold" while a normal phone call has the audio (and on the other phone).
            <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(245,158,11,0.18)', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, marginHorizontal: 24 }}>
              <Ionicons name="pause-circle" size={26} color="#FBBF24" />
              <View style={{ flexShrink: 1 }}>
                <Txt size="sm" weight="800" color="#FBBF24">{c1130('hold.title')}</Txt>
                <Txt size="xs" color="#FDE68A">{hold === 'me' ? c1130('hold.body') : fill(c1130('hold.peer'), { name: name.split(' ')[0] })}</Txt>
              </View>
            </View>
          )}
          {resuming && phase === 'active' && <Txt size="xs" color="#FDE68A">{c1130('hold.resuming')}</Txt>}
          <ConnectionCard name={name.split(' ')[0]} />
          {/* TC-126: the viewer knows the picture is the other person's screen (not their camera). */}
          {remoteVideo?.source === 'screen_share' && phase === 'active' && <ShareChip trackRef={remoteVideo} name={name} />}
          {/* 21 Dec (tester row 17): no red "Sharing your screen" banner or explanation over the call while I share
              (the Share button shows "Stop sharing" and Android shows its own sharing icon). Only the one real problem is
              still said — TC-342: single-app sharing and the chosen app is off my screen, so the other person sees nothing. */}
          {screenSharing && shareHidden && <Txt size="xs" weight="700" color="#FBBF24" style={{ textAlign: 'center', marginHorizontal: 24 }}>{c1201('ss.meHidden')}</Txt>}
          {media === 'VIDEO' && phase === 'active' && <PipOffNote />}
        </View>

        {/* The other person's shared screen: fitted into its own box, above the controls. */}
        {boxed && remoteVideo && <ShareStage trackRef={remoteVideo} who={peerId} name={name} />}
        {/* Reactions over a full-screen video rise from the middle of the call area (never into the controls). */}
        {mode === 'fill' && !!peerId && <TileReactions who={peerId} />}
        {mode !== 'none' && !selfVisible && <TileReactions who={myId} hand={false} lane={2} />}
        {selfVisible && <SelfPreview trackRef={lk ? localVideo : null} url={lk ? null : localStreamUrl} who={myId} small={boxed} top={mode === 'fill' ? Math.max(60, insets.top + 16) + 96 : insets.top + 64} />}
      </View>

      {offerMessage && <LeaveMessage peerId={peerId!} light={look.light} />}

      {/* Controls: their own region at the bottom, above the system navigation bar (TC-341). */}
      <View style={{ paddingBottom: Math.max(insets.bottom + 16, 32), paddingTop: boxed ? 0 : 8, gap: boxed ? 18 : 26 }}>
        {phase === 'active' && connected && <ReactionBar />}
        <View style={{ flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: 24 }}>
          <CallAction icon={muted ? 'mic-off' : 'mic'} label={tr('call.mute')} active={muted} onPress={toggleMute} small />
          {media === 'VIDEO' && <CallAction icon={cameraOn ? 'videocam' : 'videocam-off'} label={tr('call.video')} active={!cameraOn} onPress={toggleCamera} small />}
          {/* TC-293: switch camera as a button too (it was only a tap on the preview), as in link and group calls. */}
          {media === 'VIDEO' && cameraOn && <CallAction icon="camera-reverse" label={tr('call.flip')} onPress={() => { void flipCamera() }} small />}
          {multiRoute
            ? <CallAction icon={ROUTE_ICON[route ?? (speakerOn ? 'speaker' : 'earpiece')]} label={cx('cx.audio')} active={route === 'speaker'} onPress={() => setRouteSheet(true)} small />
            : <CallAction icon="volume-high" label={tr('call.speaker')} active={speakerOn} onPress={toggleSpeaker} small />}
        </View>
        {/* 21 Dec (tester row 14): the rest in a second row with End, so none falls off the screen. */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'center', paddingHorizontal: 16 }}>
          <CallAction icon="call" color="#EF4444" label={tr('call.end')} rotate onPress={hangUp} />
          {phase === 'active' && <MoreCallActions />}
        </View>
      </View>

      <RouteSheet visible={routeSheet} routes={routes} current={route} onPick={(r) => { setRoute(r); setRouteSheet(false) }} onClose={() => setRouteSheet(false)} />
      <AvatarReactionLayer />
    </View>
    </CallSurfaceContext.Provider>
  )
}

/**
 * 29 Dec (tester rows 52–53, approved design): the voice call screen — photo, name, duration, "End-to-end encrypted",
 * six controls in two rows (Mute, React, Video call / Speaker, Share screen, Message) and End call at the bottom.
 * Colours follow the app's Light / Dark theme; the layout stays the same in both.
 */
function VoiceCallScreen({ name, subtitle, status, peerId, myId, connected, offerMessage, routeSheet, setRouteSheet, multiRoute, share }: {
  name: string; subtitle?: string | null; status: string; peerId: string | null; myId: string; connected: boolean; offerMessage: boolean
  routeSheet: boolean; setRouteSheet: (v: boolean) => void; multiRoute: boolean
  /** 30 Dec: the other person's shared screen — shown where the photo was; the rest of the screen stays the same. */
  share?: TrackRef | null
}) {
  const th = useTheme()
  const t9 = useT1229()
  const tr = useT()
  const cx = useCxT()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { phase, lk, muted, speakerOn, toggleMute, toggleSpeaker, hangUp, routes, route, setRoute, screenSharing, toggleScreenShare, switchToVideo, setMinimized, notice } = useCallStore()
  const [reacting, setReacting] = useState(false)
  // 30 Dec: while I share one app and it isn't on my screen, the other person sees nothing - say so here too.
  const shareHidden = useCallStore((st) => st.shareHidden)
  const c1201 = useCall1201T()
  const light = !th.dark
  const fg = th.colors.text
  const sub = th.colors.textMuted
  const live = phase === 'active' && connected
  const canShare = !!lk && Platform.OS === 'android'
  const openChat = () => {
    if (!peerId) return
    setMinimized(true)
    router.push({ pathname: '/chat/[id]', params: { id: peerId, kind: 'direct' } } as never)
  }
  const controls: { key: string; icon: keyof typeof Ionicons.glyphMap; label: string; on?: boolean; disabled?: boolean; onPress: () => void }[] = [
    { key: 'mute', icon: muted ? 'mic-off' : 'mic', label: tr('call.mute'), on: muted, onPress: toggleMute },
    { key: 'react', icon: 'happy-outline', label: t9('vc.react'), on: reacting, disabled: !live || !lk, onPress: () => setReacting((v) => !v) },
    { key: 'video', icon: 'videocam-outline', label: t9('vc.video'), disabled: !live || !lk, onPress: () => { void switchToVideo() } },
    multiRoute
      ? { key: 'speaker', icon: ROUTE_ICON[route ?? (speakerOn ? 'speaker' : 'earpiece')], label: cx('cx.audio'), on: route === 'speaker', onPress: () => setRouteSheet(true) }
      : { key: 'speaker', icon: 'volume-high', label: tr('call.speaker'), on: speakerOn, onPress: toggleSpeaker },
    { key: 'share', icon: screenSharing ? 'stop-circle-outline' : 'tv-outline', label: t9(screenSharing ? 'vc.stopShare' : 'vc.share'), on: screenSharing, disabled: !live || !canShare, onPress: () => { void toggleScreenShare() } },
    { key: 'message', icon: 'chatbubble-ellipses-outline', label: t9('vc.sendMessage'), disabled: !peerId, onPress: openChat }
  ]
  const btnBg = light ? 'rgba(20,16,60,0.06)' : 'rgba(255,255,255,0.12)'
  return (
    <View style={{ flex: 1, backgroundColor: th.colors.bg }}>
      <LinearGradient colors={light ? ['#EAE4FF', '#F6F3FF', '#FFFFFF'] : ['#1A1142', '#0B0B22', '#05040F']} style={FILL} />
      <MinimizeButton light={light} />
      {share ? (
        <View style={{ flex: 1, paddingTop: insets.top + 24 }}>
          <View style={{ alignItems: 'center', gap: 4, paddingHorizontal: 72 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%' }}>
              <Txt size="lg" weight="800" color={fg} numberOfLines={1} style={{ flexShrink: 1 }}>{name}</Txt>
              <VerifiedMark userId={peerId} size={BADGE_SIZE.header} />
            </View>
            <Txt size="sm" color={sub} weight="600">{status}</Txt>
            {phase === 'active' && <ShareChip trackRef={share} name={name} />}
          </View>
          <ShareStage trackRef={share} who={peerId} name={name} />
        </View>
      ) : (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 24, paddingTop: insets.top + 40 }}>
        <View style={{ padding: 5, borderRadius: 999, borderWidth: 2, borderColor: th.colors.glassBorder, backgroundColor: th.colors.accentSoft }}>
          <AvatarWithReactions name={name} id={peerId ?? 'x'} size={132} who={peerId ?? 'x'} me={myId} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '90%', marginTop: 6 }}>
          <Txt size="xxl" weight="800" color={fg} numberOfLines={1} style={{ flexShrink: 1 }}>{name}</Txt>
          <VerifiedMark userId={peerId} size={BADGE_SIZE.profile} />
        </View>
        {!!subtitle && <Txt size="sm" color={sub} numberOfLines={1}>{subtitle}</Txt>}
        <Txt color={sub} weight="600">{status}</Txt>
        {!!notice && phase === 'active' && <Txt size="xs" color="#B45309" style={{ textAlign: 'center' }}>{notice}</Txt>}
        {screenSharing && shareHidden && <Txt size="xs" weight="700" color="#B45309" style={{ textAlign: 'center' }}>{c1201('ss.meHidden')}</Txt>}
        {/* Owner's picture: "End-to-end encrypted call" in a pill with a line on each side. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'stretch', marginTop: 4 }}>
          <View style={{ flex: 1, height: 1, backgroundColor: th.colors.glassBorder }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 32, borderRadius: 16, backgroundColor: th.colors.accentSoft, borderWidth: 1, borderColor: th.colors.glassBorder }}>
            <Ionicons name="lock-closed" size={13} color={th.colors.primary} />
            <Txt size="sm" weight="700" color={fg}>{t9('vc.e2eCall')}</Txt>
          </View>
          <View style={{ flex: 1, height: 1, backgroundColor: th.colors.glassBorder }} />
        </View>
        <ConnectionCard name={name.split(' ')[0]} />
        {!!peerId && <TileReactions who={peerId} />}
      </View>
      )}

      {offerMessage && <LeaveMessage peerId={peerId!} light={light} />}

      <View style={{ paddingBottom: Math.max(insets.bottom + 18, 32), paddingTop: 8, gap: 18, alignItems: 'center' }}>
        {/* Always mounted (Fabric), shown while React is on. */}
        <View collapsable={false} pointerEvents={reacting && live ? 'auto' : 'none'} style={{ flexDirection: 'row', gap: 8, opacity: reacting && live ? 1 : 0, height: reacting && live ? 44 : 0, overflow: 'hidden' }}>
          {CALL_REACTIONS.map((e) => (
            <Pressable key={e} onPress={() => { if (lk) sendCallData(lk, myId, { t: 'react', emoji: e }) }} accessibilityRole="button" accessibilityLabel={`${t9('vc.react')} ${e}`} hitSlop={4}
              style={({ pressed }) => [{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: btnBg }, pressed && { transform: [{ scale: 1.15 }] }]}>
              <Txt style={{ fontSize: 22 }}>{e}</Txt>
            </Pressable>
          ))}
        </View>
        <View collapsable={false} style={{ width: '100%', maxWidth: 380, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 18, paddingHorizontal: 28 }}>
          {controls.map((c) => (
            <Pressable key={c.key} onPress={c.disabled ? undefined : c.onPress} accessibilityRole="button" accessibilityLabel={c.label} accessibilityState={{ disabled: !!c.disabled, selected: !!c.on }}
              style={({ pressed }) => [{ width: '30%', alignItems: 'center', gap: 8, opacity: c.disabled ? 0.4 : 1 }, pressed && { opacity: 0.7 }]}>
              <View style={{ width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: c.on ? th.colors.primary : light ? '#FFFFFF' : 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: c.on ? th.colors.primary : th.colors.glassBorder, shadowColor: '#5B21B6', shadowOpacity: light ? 0.12 : 0, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: light ? 3 : 0 }}>
                <Ionicons name={c.icon} size={26} color={c.on ? '#fff' : c.key === 'video' ? th.colors.primary : fg} />
              </View>
              <Txt size="sm" weight="600" color={fg} numberOfLines={1}>{c.label}</Txt>
            </Pressable>
          ))}
        </View>
        <Pressable onPress={() => { void hangUp() }} accessibilityRole="button" accessibilityLabel={tr('call.end')}
          style={({ pressed }) => [{ width: 72, height: 72, borderRadius: 36, backgroundColor: '#EF4444', alignItems: 'center', justifyContent: 'center', marginTop: 4, shadowColor: '#EF4444', shadowOpacity: 0.45, shadowRadius: 12, elevation: 6 }, pressed && { opacity: 0.8 }]}>
          <Ionicons name="call" size={32} color="#fff" style={{ transform: [{ rotate: '135deg' }] }} />
        </Pressable>
        <Txt weight="700" color={fg} style={{ marginTop: -10 }}>{t9('vc.end')}</Txt>
      </View>

      <RouteSheet visible={routeSheet} routes={routes} current={route} onPick={(r) => { setRoute(r); setRouteSheet(false) }} onClose={() => setRouteSheet(false)} />
      <AvatarReactionLayer />
    </View>
  )
}

function RouteSheet({ visible, routes, current, onPick, onClose }: { visible: boolean; routes: AudioRoute[]; current: AudioRoute | null; onPick: (r: AudioRoute) => void; onClose: () => void }) {
  const cx = useCxT()
  const icon: Record<AudioRoute, keyof typeof Ionicons.glyphMap> = { earpiece: 'phone-portrait-outline', speaker: 'volume-high', headset: 'headset', bluetooth: 'bluetooth' }
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: '#12122A', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 34, gap: 4 }}>
          <Txt size="lg" weight="800" color="#fff" style={{ marginBottom: 6 }}>{cx('cx.audio')}</Txt>
          {routes.map((r) => (
            <Pressable key={r} onPress={() => onPick(r)} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 }}>
              <Ionicons name={icon[r]} size={22} color={current === r ? BRAND.cyan : '#E2E8F0'} />
              <Txt color={current === r ? BRAND.cyan : '#E2E8F0'} weight="600" style={{ flex: 1 }}>{cx(`cx.route.${r}` as CxKey)}</Txt>
              {current === r && <Ionicons name="checkmark" size={20} color={BRAND.cyan} />}
            </Pressable>
          ))}
        </View>
      </Pressable>
    </Modal>
  )
}

function CallAction({ icon, label, color, onPress, rotate, active, small }:
  { icon: keyof typeof Ionicons.glyphMap; label: string; color?: string; onPress: () => void; rotate?: boolean; active?: boolean; small?: boolean }) {
  // 30 Dec: same round buttons as the voice call screen (theme colours; dark glass over a full-screen video).
  const th = useTheme()
  const surface = useContext(CallSurfaceContext)
  const look = useCallLook(surface)
  const size = small ? 60 : 72
  const bg = color ?? (active ? th.colors.primary : look.light ? '#FFFFFF' : 'rgba(255,255,255,0.14)')
  const fg = color || active ? '#fff' : look.fg
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: !!active }}
      style={({ pressed }) => [{ alignItems: 'center', gap: 8, minWidth: 72 }, pressed && { opacity: 0.7 }]}>
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center',
        borderWidth: color ? 0 : 1, borderColor: active ? th.colors.primary : surface === 'video' ? 'rgba(255,255,255,0.18)' : th.colors.glassBorder,
        shadowColor: color ?? '#5B21B6', shadowOpacity: color ? 0.45 : look.light ? 0.12 : 0, shadowRadius: color ? 12 : 8, shadowOffset: { width: 0, height: 3 }, elevation: color ? 6 : look.light ? 3 : 0 }}>
        <Ionicons name={icon} size={small ? 26 : 32} color={fg} style={rotate ? { transform: [{ rotate: '135deg' }] } : undefined} />
      </View>
      <Txt size="sm" weight={color ? '700' : '600'} color={look.fg} numberOfLines={1} style={surface === 'video' ? SHADOW : undefined}>{label}</Txt>
    </Pressable>
  )
}

/** Emoji tray + raise hand, shown above the call controls (LiveKit calls only). */
function ReactionBar() {
  const lk = useCallStore((s) => s.lk)
  const myId = useAuthStore((s) => s.userId) ?? 'me'
  const handUp = useCallReactions((s) => !!s.hands[myId])
  const r8 = useR8T()
  const [open, setOpen] = useState(false)
  const look = useCallLook(useContext(CallSurfaceContext))
  if (!lk) return null
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, paddingHorizontal: 16 }}>
      {open
        ? CALL_REACTIONS.map((e) => (
          <Pressable key={e} onPress={() => sendCallData(lk, myId, { t: 'react', emoji: e })} accessibilityRole="button" accessibilityLabel={`${r8('r8.cr.react')} ${e}`} hitSlop={4}
            style={({ pressed }) => [{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: look.chipBg }, pressed && { transform: [{ scale: 1.15 }] }]}>
            <Txt style={{ fontSize: 22 }}>{e}</Txt>
          </Pressable>
        ))
        : (
          <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={r8('r8.cr.react')}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: look.chipBg }}>
            <Ionicons name="happy-outline" size={20} color={look.fg} />
            <Txt size="sm" weight="700" color={look.fg}>{r8('r8.cr.react')}</Txt>
          </Pressable>
        )}
      {open && (
        <Pressable onPress={() => setOpen(false)} accessibilityRole="button" accessibilityLabel={r8('r8.mc.close')} hitSlop={6}
          style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="close" size={18} color={look.sub} />
        </Pressable>
      )}
      <Pressable onPress={() => sendCallData(lk, myId, { t: 'hand', up: !handUp })} accessibilityRole="button" accessibilityState={{ selected: handUp }} accessibilityLabel={r8(handUp ? 'r8.cr.lower' : 'r8.cr.raise')}
        style={{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: handUp ? '#FBBF24' : look.chipBg }}>
        <Txt style={{ fontSize: 20 }}>✋</Txt>
      </Pressable>
    </View>
  )
}

/**
 * Floating emoji and the ✋ badge for one participant, drawn over their tile / avatar area. Each emoji
 * starts at the CENTRE of that area and rises smoothly, staying inside it (fully visible), then fades.
 * lane shifts mine sideways when both people's reactions share one area.
 */
function TileReactions({ who, hand = true, lane = 0 }: { who: string; hand?: boolean; lane?: number }) {
  const floating = useCallReactions((s) => s.floating)
  const handUp = useCallReactions((s) => !!s.hands[who])
  const [h, setH] = useState(0)
  const mine = floating.filter((f) => f.from === who)
  const path = reactionPath(h)
  return (
    <View pointerEvents="none" onLayout={(e: LayoutChangeEvent) => setH(e.nativeEvent.layout.height)} style={FILL}>
      {h > 0 && mine.map((f) => <FloatingEmoji key={f.id} emoji={f.emoji} offset={laneOf(f.id) + lane} top={path.top} travel={path.travel} />)}
      {hand && handUp && <HandBadge style={{ position: 'absolute', top: 8, right: 8 }} />}
    </View>
  )
}

function HandBadge({ style }: { style: object }) {
  const r8 = useR8T()
  return (
    <View accessibilityLabel={r8('r8.cr.handUp')} style={[{ width: 32, height: 32, borderRadius: 16, backgroundColor: '#FBBF24', alignItems: 'center', justifyContent: 'center' }, style]}>
      <Txt style={{ fontSize: 17 }}>✋</Txt>
    </View>
  )
}

function FloatingEmoji({ emoji, offset, top, travel }: { emoji: string; offset: number; top: number; travel: number }) {
  const [v] = useState(() => new Animated.Value(0))
  useEffect(() => {
    const a = Animated.timing(v, { toValue: 1, duration: REACTION_MS, easing: Easing.out(Easing.quad), useNativeDriver: true })
    a.start()
    return () => a.stop()
  }, [v])
  return (
    <Animated.View style={{
      position: 'absolute', top, left: '50%', width: 44, height: 44, marginLeft: -22 + offset * 28, alignItems: 'center', justifyContent: 'center',
      opacity: v.interpolate({ inputRange: [0, 0.08, 0.65, 1], outputRange: [0, 1, 1, 0] }),
      transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -travel] }) }, { scale: v.interpolate({ inputRange: [0, 0.12, 0.3, 1], outputRange: [0.5, 1.2, 1, 1] }) }]
    }}>
      {/* Fixed line height: Android otherwise clips the top of large emoji. */}
      <Txt style={{ fontSize: 30, lineHeight: 40, textAlign: 'center', includeFontPadding: false }}>{emoji}</Txt>
    </Animated.View>
  )
}

/** After an unanswered outgoing call: leave a voice or video message (opens the chat ready to record). */
function LeaveMessage({ peerId, light }: { peerId: string; light?: boolean }) {
  const r8 = useR8T()
  const router = useRouter()
  const reset = useCallStore((s) => s.reset)
  const go = (mode: ComposeMode) => { reset(); router.push(composeRoute(peerId, mode) as never) }
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 12, paddingHorizontal: 20, marginBottom: 18 }}>
      <Pressable onPress={() => go('voice')} accessibilityRole="button" style={({ pressed }) => [{ flex: 1, maxWidth: 190, alignItems: 'center', gap: 8, paddingVertical: 14, borderRadius: 18, backgroundColor: light ? 'rgba(20,16,60,0.06)' : 'rgba(255,255,255,0.12)' }, pressed && { opacity: 0.7 }]}>
        <Ionicons name="mic" size={24} color={light ? '#141A33' : '#fff'} />
        <Txt size="sm" weight="700" color={light ? '#141A33' : '#fff'} style={{ textAlign: 'center' }}>{r8('r8.mc.voice')}</Txt>
      </Pressable>
      <Pressable onPress={() => go('videonote')} accessibilityRole="button" style={({ pressed }) => [{ flex: 1, maxWidth: 190, alignItems: 'center', gap: 8, paddingVertical: 14, borderRadius: 18, backgroundColor: light ? 'rgba(20,16,60,0.06)' : 'rgba(255,255,255,0.12)' }, pressed && { opacity: 0.7 }]}>
        <Ionicons name="videocam" size={24} color={light ? '#141A33' : '#fff'} />
        <Txt size="sm" weight="700" color={light ? '#141A33' : '#fff'} style={{ textAlign: 'center' }}>{r8('r8.mc.video')}</Txt>
      </Pressable>
    </View>
  )
}

/**
 * TC-140: what happened to the connection, in plain words, with what the person can do about it.
 * Never a silent stop: interrupted → waiting → back (offer to share again) or failed (Retry / End call).
 */
function ConnectionCard({ name }: { name: string }) {
  const c1130 = useCallT()
  const phase = useCallStore((s) => s.phase)
  const reconnecting = useCallStore((s) => s.reconnecting)
  const recovery = useCallStore((s) => s.recovery)
  const peerInterrupted = useCallStore((s) => s.peerInterrupted)
  const sharing = useCallStore((s) => s.screenSharing)
  const shareInterrupted = useCallStore((s) => s.shareInterrupted)
  const notice = connectionNotice({ phase, reconnecting, recovery, peerInterrupted })
  if (notice === 'none') return null
  const btn = (label: string, onPress: () => void, primary = false) => (
    <Pressable onPress={onPress} accessibilityRole="button" style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, backgroundColor: primary ? '#F59E0B' : 'rgba(255,255,255,0.12)' }}>
      <Txt size="xs" weight="700" color={primary ? '#111827' : '#F8FAFC'}>{label}</Txt>
    </Pressable>
  )
  const title = notice === 'failed' ? c1130('cut.failedTitle') : notice === 'shareAgain' ? c1130('cut.backTitle') : notice === 'peer' ? null : c1130('cut.title')
  const body = notice === 'failed' ? c1130('cut.failedBody')
    : notice === 'shareAgain' ? c1130('cut.shareAgain')
    : notice === 'peer' ? fill(c1130('cut.peer'), { name })
    : notice === 'waiting' ? `${sharing || shareInterrupted ? c1130('cut.share') : c1130('cut.call')} ${c1130('cut.waiting')}`
    : sharing || shareInterrupted ? c1130('cut.share') : c1130('cut.call')
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ marginHorizontal: 24, gap: 8, backgroundColor: 'rgba(245,158,11,0.16)', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {notice === 'interrupted' || notice === 'waiting' || notice === 'peer'
          ? <ActivityIndicator size="small" color="#FBBF24" />
          : <Ionicons name={notice === 'failed' ? 'cloud-offline' : 'cloud-done'} size={20} color="#FBBF24" />}
        <View style={{ flexShrink: 1 }}>
          {!!title && <Txt size="sm" weight="800" color="#FBBF24">{title}</Txt>}
          <Txt size="xs" color="#FDE68A">{body}</Txt>
        </View>
      </View>
      {notice === 'failed' && (
        <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'flex-end' }}>
          {btn(c1130('endCall'), () => { void useCallStore.getState().hangUp() })}
          {btn(c1130('retry'), () => useCallStore.getState().retryRecovery(), true)}
        </View>
      )}
      {notice === 'shareAgain' && (
        <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'flex-end' }}>
          {btn(c1130('notNow'), () => useCallStore.getState().resumeScreenShare(false))}
          {btn(c1130('cut.shareAgainYes'), () => useCallStore.getState().resumeScreenShare(true), true)}
        </View>
      )}
    </View>
  )
}


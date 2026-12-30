import { useAppPrefs } from '../prefs/appPrefs'
import { callAlert } from '../../features/contacts/contactNotifyModel'
import { Platform } from 'react-native'
import { ExiCalls } from '../../../modules/exi-calls'
import { toneFor, nextTone, toneDiff, type ToneState, type ToneEvent, type CallTone } from './callTones'

/**
 * Call audio via react-native-incall-manager: in-call audio mode (voice volume keys, proximity
 * sensor), the incoming RINGTONE and the caller-side RINGBACK. Which tone plays is decided by the pure
 * state machine in callTones.ts — the caller's phone never plays the incoming ringtone, ringback only
 * starts once a callee device confirmed it is ringing, and every terminal event stops all tones.
 *
 * Routing (earpiece / speaker / headset / Bluetooth) belongs to ONE owner per call: LiveKit's
 * AudioSession when the call runs over LiveKit (see livekitSession.ts), incall-manager only for the
 * P2P fallback. Two managers forcing the speakerphone against each other was a cause of calls coming
 * out of the loudspeaker (echo, poor quality). Loaded lazily so Expo Go (no native module) still runs.
 */
let mod: any = null
function icm() {
  if (mod === null) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const m = require('react-native-incall-manager'); mod = m?.default ?? m
    } catch { mod = false }
  }
  return mod || null
}

// '_BUNDLE_' = res/raw/incallmanager_ringback (copied by plugins/withCallSounds.js, which now fails the
// build if the file is missing). '_DEFAULT_' would be the user's own RINGTONE.
const RINGBACK = '_BUNDLE_'

/**
 * The incoming ringtone: ExiWave's own ringer (the phone's ringtone + vibration, falls back to the
 * bundled tone, follows the silent/vibrate switch). incall-manager's ringtone stayed silent on many
 * phones; it's only used on builds without the ringer.
 */
let nativeRing = false
let previewTimer: ReturnType<typeof setTimeout> | null = null
/** This caller's ring settings (per-contact, row 50 of 23 Nov); set right before the 'incoming' event. */
let ringProfile: { ring: 'default' | 'bundled' | 'none'; vibrate: boolean } = { ring: 'default', vibrate: true }
function startRing() {
  const p = ringProfile
  // Builds without startRingingWith (older APKs) keep the normal ringer.
  if ((p.ring !== 'default' || !p.vibrate) && typeof ExiCalls.startRingingWith === 'function') {
    nativeRing = ExiCalls.startRingingWith(p.ring, p.vibrate) === true
    if (nativeRing) return
  }
  if (p.ring === 'none') { nativeRing = false; return }
  nativeRing = ExiCalls.startRinging() === true
  if (!nativeRing) { try { icm()?.startRingtone('_DEFAULT_', [0, 1000, 1000], 'default', 30) } catch { /* ignore */ } }
}
function stopRing() {
  ExiCalls.stopRinging()
  if (!nativeRing) { try { icm()?.stopRingtone() } catch { /* ignore */ } }
  nativeRing = false
}

let tone: ToneState = { dir: 'none' }
let playing: CallTone = 'none'
let modeOn = false
let icmRoutes = true

function apply() {
  const want = toneFor(tone)
  const { stop, start } = toneDiff(playing, want)
  const m = icm()
  for (const t of stop) {
    try { if (t === 'ringtone') stopRing(); else if (t === 'ringback') m?.stopRingback() } catch { /* ignore */ }
  }
  if (start === 'ringtone') startRing()
  if (start === 'ringback') { try { m?.startRingback(RINGBACK) } catch { /* ignore */ } }
  playing = want
}

export const callAudio = {
  /**
   * 18 Dec (owner: "tapped the call notification, ExiWave opened, no ringtone"): the ringtone may have been
   * stopped from outside (clearing the call notification also stops the phone's ringer, which the app's
   * ringtone uses). If we should be ringing, ring again.
   */
  ensureRinging() { if (playing === 'ringtone') { try { stopRing() } catch { /* ignore */ } startRing() } },
  /** Feed a call event; the right tone (or none) follows. Safe to call repeatedly with duplicates. */
  event(e: ToneEvent) { tone = nextTone(tone, e); apply() },
  /** How the next incoming call should ring (per-contact settings); call before event('incoming'). */
  setRingProfile(p: { ring: 'default' | 'bundled' | 'none'; vibrate: boolean } | null) {
    // No caller-specific setting: the app-wide choice (Settings → Notifications → Ringtone; TC-322).
    if (p) { ringProfile = p; return }
    const g = useAppPrefs.getState()
    ringProfile = callAlert(null, { tone: g.callRingtone, vibrate: g.callVibrate })
  },
  /** Current tone (diagnostics / tests on device). */
  get tone(): CallTone { return playing },

  /**
   * Enter in-call audio mode once (dialing or answering). `icmRouting=false` when LiveKit owns routing.
   * No ringback is started here — that waits for remote alerting.
   */
  begin(media: 'AUDIO' | 'VIDEO', icmRouting: boolean) {
    icmRoutes = icmRouting
    const m = icm(); if (!m || modeOn) return
    try {
      m.start({ media: media === 'VIDEO' ? 'video' : 'audio', auto: true, ringback: '' })
      modeOn = true
      if (icmRoutes) m.setForceSpeakerphoneOn(media === 'VIDEO') // video → speaker, voice → earpiece
      if (Platform.OS === 'android') m.setKeepScreenOn(true)
    } catch { /* ignore */ }
  },
  /** P2P only: speaker on/off through incall-manager (LiveKit calls route through LiveKitSession). */
  setSpeaker(on: boolean) { if (!icmRoutes) return; const m = icm(); if (!m) return; try { m.setForceSpeakerphoneOn(on) } catch { /* ignore */ } },
  /**
   * Settings → test / preview a ringtone (TC-322): `profile` = the choice to hear (default: the app-wide one).
   * Ignored while a real call is in progress; stops by itself after 6 s.
   */
  previewRingtone(on: boolean, profile?: { ring: 'default' | 'bundled' | 'none'; vibrate: boolean }) {
    if (tone.dir !== 'none') return
    if (previewTimer) { clearTimeout(previewTimer); previewTimer = null }
    if (!on) { stopRing(); return }
    const p = useAppPrefs.getState()
    ringProfile = profile ?? callAlert(null, { tone: p.callRingtone, vibrate: p.callVibrate })
    startRing()
    previewTimer = setTimeout(() => { previewTimer = null; if (tone.dir === 'none') stopRing() }, 6000)
  },
  /** End of call: all tones off, normal audio restored, nothing left running. */
  stop() {
    tone = { dir: 'none' }; apply()
    const m = icm()
    if (m && modeOn) { try { m.setKeepScreenOn(false); m.stop() } catch { /* ignore */ } }
    modeOn = false
    icmRoutes = true
  }
}

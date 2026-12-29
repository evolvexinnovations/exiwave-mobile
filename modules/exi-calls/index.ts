import { Platform } from 'react-native'

/** Android call helpers (full-screen ringing, picture-in-picture, screen-share service). No-ops elsewhere. */
type Native = {
  showIncomingCall(callId: string, callerName: string, isVideo: boolean, baseUrl: string): void
  /** 18 Dec: the SIM's (else the network's) country, ISO-2 ('' unknown). */
  simCountry(): string
  /** 18 Dec: show ExiWave over the lock screen while a call rings or is on. */
  setCallOverLock(on: boolean): boolean
  /** 18 Dec: "Display over other apps" — lets a call open ExiWave's call screen while the phone is in use. */
  canOpenOverApps(): boolean
  openOverAppsSettings(): boolean
  cancelIncomingCall(callId: string): void
  canUseFullScreen(): boolean
  isPipSupported(): boolean
  enterPip(w: number, h: number): boolean
  setAutoPip(on: boolean, w: number, h: number): void
  isInPip(): boolean
  /** 22 Dec: the floating window's Mute / Camera / End buttons follow the call. Optional: older native builds lack it. */
  setPipControls?(muted: boolean, videoOn: boolean): boolean
  /** 22 Dec: the next floating-window button tap, or null. */
  takePipAction?(): 'mute' | 'video' | 'end' | null
  pipAllowed(): boolean
  openPipSettings(): boolean
  startScreenShareService(title: string): void
  stopScreenShareService(): void
  takeNativeCrash(): string | null
  /** Phone-style ringing (ringtone + vibration); stopRinging ends it. */
  startRinging(): boolean
  /** Per-caller ringing: tone 'default' (phone ringtone) | 'bundled' (ExiWave's) | 'none'; vibrate on/off. */
  startRingingWith?(tone: 'default' | 'bundled' | 'none', vibrate: boolean): boolean
  stopRinging(): boolean
  /** 'offhook' while a normal phone call is going on, 'ringing' while one rings, else 'idle'. */
  phoneCallState(): 'offhook' | 'ringing' | 'idle'
  /** False on Android 12+ until the Phone permission (READ_PHONE_STATE) is granted. */
  canReadCallState(): boolean
  /** For incoming-call pushes while the app is closed: server address (…/api/v1) and contact names JSON {userId: name}. */
  setCallConfig(apiV1: string, namesJson: string): boolean
  /** Group names for chat-push banners while the app is closed: JSON {groupId: name}. */
  setGroupNames(json: string): boolean
  /** When the last 'call' / 'message' push reached this phone (ms since epoch, 0 = never). */
  lastPushAt(kind: 'call' | 'message'): number
  /** 29 Dec (row 40): play a bundled tone (res/raw name, no extension) on the notification (or ringtone) volume. Optional: older native builds lack it. */
  previewSound?(name: string, ring: boolean): boolean
  stopPreviewSound?(): boolean
  /** 29 Dec (row 46): 'silent' / 'vibrate' / 'normal' ('unknown' if it can't be read). Optional: older native builds lack it. */
  ringerMode?(): 'silent' | 'vibrate' | 'normal' | 'unknown'
  /** The keyboard's top edge in window dp from the window insets (window height when hidden); -1 unknown (old Android / older native build). */
  /** TC-322: the ringtone choices the closed app rings with (JSON from nativeRingJson). */
  setRingPrefs(json: string): boolean
  imeTopDp(): number
  /** TC-351: place a phone-network call (ACTION_CALL with permission, else the dialer). */
  placePhoneCall(number: string): 'call' | 'dial' | 'failed'
  /** TC-348: the keyboard's top edge in the window of the view with this tag (a Modal has its own window); -1 = unknown. */
  imeTopDpFor(viewTag: number): Promise<number>
  /** TC-342: the shared app is on the sharer's screen ('visible'), off it ('hidden': the viewer sees black), or 'unknown'. */
  screenCaptureVisible(): 'visible' | 'hidden' | 'unknown'
  /** Status video: first maxMs, short side ≤ shortSide px, re-encoded at bitrate. Rejects if this phone can't. */
  prepareStatusVideo(uri: string, maxMs: number, srcWidth: number, srcHeight: number, shortSide: number, bitrate: number): Promise<{ uri: string; size: number; durationMs: number }>
  /** Settings → Notifications: styled-channel suffix for pushes handled while the app is closed ('' = default). */
  setNotifStyle(suffix: string): boolean
  /** ExiScan: installed apps that open this upi:// link (intent resolution). icon = PNG data URI or null. */
  upiApps(uri: string): { id: string; label: string; icon: string | null }[]
  /** ExiScan: open the ORIGINAL upi:// link in package `pkg` ('' = Android's chooser). Never means "paid". */
  launchUpi(uri: string, pkg: string, chooserTitle: string): 'launched' | 'noApp' | 'unavailable' | 'failed'
  /** ExiScan Wi-Fi QR: Android 11+ "save this network" sheet. security 'WPA' | 'SAE' | 'open' ('WEP' → unsupported). */
  addWifi(ssid: string, password: string, security: string, hidden: boolean): 'opened' | 'unsupported' | 'invalid' | 'failed'
  /** Automatic OTP: waits (≤5 min) for the next SMS with a code; Android asks the person first. The message text, or null. Older native builds lack it. */
  awaitSmsCode?(): Promise<string | null>
  cancelSmsCode?(): boolean
  /** tweetnacl secretbox / secretbox.open, same bytes, off the JS thread (NaclSecretbox.kt). Older native builds lack them. */
  secretboxSeal?(msg: Uint8Array, nonce: Uint8Array, key: Uint8Array): Promise<Uint8Array>
  secretboxOpen?(box: Uint8Array, nonce: Uint8Array, key: Uint8Array): Promise<Uint8Array | null>
  /** 21 Dec: seal / open a file into another file (file:// URIs), a piece at a time. Absent in older builds. */
  secretboxSealFile?(input: string, output: string, nonce: Uint8Array, key: Uint8Array): Promise<number>
  secretboxOpenFile?(input: string, output: string, nonce: Uint8Array, key: Uint8Array): Promise<boolean>
}

let native: Native | null = null
if (Platform.OS === 'android') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    native = (require('expo-modules-core') as typeof import('expo-modules-core')).requireNativeModule<Native>('ExiCalls')
  } catch { native = null }
}
const noop = () => {}
const fallback: Native = {
  showIncomingCall: noop, cancelIncomingCall: noop, setCallOverLock: () => false, simCountry: () => '', canOpenOverApps: () => true, openOverAppsSettings: () => false, canUseFullScreen: () => false, isPipSupported: () => false,
  enterPip: () => false, setAutoPip: noop, isInPip: () => false, pipAllowed: () => true, openPipSettings: () => false, startScreenShareService: noop, stopScreenShareService: noop, takeNativeCrash: () => null,
  startRinging: () => false, stopRinging: () => false, phoneCallState: () => 'idle', canReadCallState: () => true, setCallConfig: () => false, setGroupNames: () => false, lastPushAt: () => 0, imeTopDp: () => -1, placePhoneCall: () => 'failed', imeTopDpFor: () => Promise.resolve(-1), setRingPrefs: () => false, screenCaptureVisible: () => 'unknown',
  prepareStatusVideo: () => Promise.reject(new Error('unavailable')),
  upiApps: () => [], launchUpi: () => 'failed', addWifi: () => 'unsupported', setNotifStyle: () => false
}
/** Installed builds without this module (older APKs) get safe stand-ins. */
export const ExiCalls: Native = native
  ? new Proxy(native, {
      get: (t, k: string) => {
        const v = k in t ? (t as Record<string, unknown>)[k] : (fallback as unknown as Record<string, unknown>)[k]
        if (typeof v !== 'function') return v
        // Call native functions on the module itself, and never let one throw into the caller.
        return (...args: unknown[]) => {
          try { return (v as (...a: unknown[]) => unknown).apply(k in t ? t : fallback, args) } catch { return (fallback as unknown as Record<string, (...a: unknown[]) => unknown>)[k]?.(...args) }
        }
      }
    }) as Native
  : fallback

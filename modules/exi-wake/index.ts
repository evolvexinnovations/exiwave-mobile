import { Platform } from 'react-native'

/**
 * "Hey Exi" always-on wake word (Android only). Backed by the local native module in ./android.
 * Every call is a no-op elsewhere so the rest of the app never has to check the platform.
 */
type Native = {
  isSupported(): boolean
  isRunning(): boolean
  isModelReady(): boolean
  modelDownloadProgress(): number
  downloadModel(): Promise<boolean>
  /** False when the microphone permission is missing (nothing started). Older builds return nothing. */
  start(): boolean | void
  /** Why wake listening isn't running: ok | permission | busy | unsupported | interrupted. */
  micState(): string
  stop(): void
  pause(): void
  resume(): void
  consumeWake(): boolean
  canDrawOverlays(): boolean
  openOverlaySettings(): void
  isIgnoringBatteryOptimizations(): boolean
  requestIgnoreBatteryOptimizations(): void
  finishWakeSession(): void
  /** What the service heard right after "Hey Exi" (captured before the app even opens). */
  wakeSpeech(): { state: 'idle' | 'listening' | 'done' | 'error' | 'unavailable'; partial: string; text: string }
  ackWakeSpeech(): void
  /** Language for that capture, e.g. "te-IN". */
  setLanguage(lang: string): void
  /** Android 13+: hide/show ExiWave's preview in recent apps. False = not possible here (older Android / build). */
  setRecentsHidden(hidden: boolean): boolean
}

let native: Native | null = null
if (Platform.OS === 'android') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    native = (require('expo-modules-core') as typeof import('expo-modules-core')).requireNativeModule<Native>('ExiWake')
  } catch { native = null }
}

const noop = () => {}
const fallback: Native = {
  isSupported: () => false, isRunning: () => false, isModelReady: () => false, modelDownloadProgress: () => -1,
  downloadModel: async () => false, start: () => false, micState: () => 'ok', stop: noop, pause: noop, resume: noop, consumeWake: () => false,
  canDrawOverlays: () => true, openOverlaySettings: noop, isIgnoringBatteryOptimizations: () => true, requestIgnoreBatteryOptimizations: noop,
  finishWakeSession: noop,
  wakeSpeech: () => ({ state: 'idle', partial: '', text: '' }), ackWakeSpeech: noop, setLanguage: noop,
  setRecentsHidden: () => false
}

/** The native module, with safe stand-ins for functions an older installed build doesn't have yet. */
export const ExiWake: Native = native
  ? new Proxy(native, { get: (t, k: string) => (k in t ? (t as Record<string, unknown>)[k] : (fallback as unknown as Record<string, unknown>)[k]) }) as Native
  : fallback

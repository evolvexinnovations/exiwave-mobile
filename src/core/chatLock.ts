import * as LocalAuthentication from 'expo-local-authentication'
import { AppState } from 'react-native'
import { tNow, fill } from './i18n'
import { useR8Prefs, useLockedReveal } from '../features/security/r8Prefs'
import { useUnlockPrompt } from '../features/security/secretCode'

/**
 * Chat lock (WhatsApp-style): locked chats open only after the phone's own biometrics or
 * device PIN/pattern — or, when the user set one, the chat-lock secret code. `requireEnrolled` is
 * used when turning the lock ON, so a user can't lock themselves out on a phone with no screen lock.
 */
let inFlight: Promise<boolean> | null = null

export function authenticateForChat(chatName: string, requireEnrolled = false): Promise<boolean> {
  // One prompt at a time: opening the chat and tapping "Unlock" (or re-locking from the menu) must
  // not stack two system prompts.
  if (inFlight) return inFlight
  inFlight = chooseAndPrompt(chatName, requireEnrolled).finally(() => { inFlight = null })
  return inFlight
}

async function chooseAndPrompt(chatName: string, requireEnrolled: boolean): Promise<boolean> {
  if (!requireEnrolled) {
    // The Locked chats folder was just opened with biometrics or the secret code.
    if (useLockedReveal.getState().until > Date.now()) return true
    // A secret code is set: the prompt accepts the code or biometrics.
    if (useR8Prefs.getState().hasSecret && useUnlockPrompt.getState().hostMounted) return useUnlockPrompt.getState().ask(chatName)
  }
  return promptOnce(chatName, requireEnrolled)
}

/** Can this phone show a biometric / screen-lock prompt at all? */
export async function deviceCanAuthenticate(): Promise<boolean> {
  try {
    const hasHardware = await LocalAuthentication.hasHardwareAsync()
    const enrolled = await LocalAuthentication.isEnrolledAsync()
    const level = await LocalAuthentication.getEnrolledLevelAsync()
    return (hasHardware && enrolled) || level !== LocalAuthentication.SecurityLevel.NONE
  } catch { return false }
}

// While the system biometric / PIN screen is up, Android may report the app as "background"; the app
// lock must neither start its timer nor re-lock because of our own prompt.
let authenticating = false
let authEndedAt = 0
/** Is (or was, a moment ago) a biometric / screen-lock prompt of ours on screen? */
export function ownPromptActive(now: number): boolean {
  return authenticating || now - authEndedAt < 1500
}

/**
 * Android's BiometricPrompt must be shown by an activity that is in front (resumed). Shown while ExiWave was still
 * paused — e.g. coming back from another app's screen such as the phone's "new contact" form — it can throw
 * inside the native module and take the app down (TC-319). Wait (briefly) until ExiWave is really in front.
 */
async function untilActive(maxMs = 5000): Promise<boolean> {
  if (AppState.currentState === 'active') return true
  return new Promise<boolean>((resolve) => {
    const done = (ok: boolean) => { clearTimeout(h); sub.remove(); resolve(ok) }
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') setTimeout(() => done(true), 300) })
    const h = setTimeout(() => done(AppState.currentState === 'active'), maxMs)
  })
}

let promptInFlight: Promise<boolean> | null = null
/**
 * The phone's biometrics / screen lock only (no secret code). One system prompt at a time — a second request
 * while one is up gets the same answer instead of stacking a second prompt (TC-319). Success, failure,
 * cancel and "no biometrics" all resolve; nothing throws to the caller.
 */
export function promptOnce(chatName: string, requireEnrolled: boolean, message?: string): Promise<boolean> {
  if (promptInFlight) return promptInFlight
  promptInFlight = promptNow(chatName, requireEnrolled, message).finally(() => { promptInFlight = null })
  return promptInFlight
}

async function promptNow(chatName: string, requireEnrolled: boolean, message?: string): Promise<boolean> {
  try {
    if (!(await deviceCanAuthenticate())) return !requireEnrolled && false
    if (!(await untilActive())) return false // still not in front: no prompt now (the lock screen offers Unlock)
    authenticating = true
    // Device PIN / pattern fallback stays allowed (disableDeviceFallback: false).
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: message ?? fill(tNow('lock.prompt'), { name: chatName }), cancelLabel: tNow('common.cancel'), disableDeviceFallback: false })
    return r.success
  } catch { return false } finally { if (authenticating) { authenticating = false; authEndedAt = Date.now() } }
}

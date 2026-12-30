import { getAuth, signInWithPhoneNumber, signOut, type FirebaseAuthTypes } from '@react-native-firebase/auth'
import { Platform } from 'react-native'
import { tNow } from '../i18n'
import { UserFacingError } from '../../shared/errors'

/**
 * Phone verification through Firebase Phone Auth (Google sends the SMS — works in India without
 * our own DLT registration). The backend never trusts the phone's word: after Firebase confirms the
 * code we hand its signed ID token to /auth/firebase/verify, which checks Google's signature and
 * opens the ExiWave session. Firebase is only the SMS+code step; identity stays on our backend.
 *
 * If Firebase isn't usable on this device (no Google Play services, emulator without config, …)
 * callers fall back to the backend's own OTP path.
 */
let pending: FirebaseAuthTypes.ConfirmationResult | null = null
let pendingPhone: string | null = null

/**
 * Firebase Phone Auth is OFF: sign-in codes come from ExiWave's own SMS (MSG91, DLT-registered), which costs
 * far less. Set EXPO_PUBLIC_FIREBASE_PHONE=1 in .env to turn Google's SMS back on for a build.
 */
export function firebaseAvailable(): boolean {
  if (process.env.EXPO_PUBLIC_FIREBASE_PHONE !== '1') return false
  try { return Platform.OS !== 'web' && !!getAuth().app } catch { return false }
}

/** Ask Firebase to text a code to `e164`. Resolves when the SMS is on its way. */
export async function firebaseRequestCode(e164: string): Promise<void> {
  const auth = getAuth()
  pending = await signInWithPhoneNumber(auth, e164)
  pendingPhone = e164
}

export function firebaseHasPending(e164: string): boolean {
  return !!pending && pendingPhone === e164
}

/** Confirm the code the user typed; returns a fresh Firebase ID token proving the number. */
export async function firebaseConfirmCode(code: string): Promise<string> {
  if (!pending) throw new UserFacingError(tNow('auth.noVerification'))
  const cred = await pending.confirm(code.trim())
  const user = cred?.user ?? getAuth().currentUser
  if (!user) throw new UserFacingError(tNow('auth.verifyFailed'))
  const token = await user.getIdToken(true)
  pending = null; pendingPhone = null
  // Firebase's own session is not needed after this: ExiWave issues its own tokens.
  signOut(getAuth()).catch(() => {})
  return token
}

export { FIREBASE_FALLBACK_CODES, firebaseCode, firebaseError, firebaseErrorMessage } from './firebaseErrors'

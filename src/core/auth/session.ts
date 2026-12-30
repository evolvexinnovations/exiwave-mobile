import axios from 'axios'
import * as Network from 'expo-network'
import { onConnectivityRestored } from '../network/connectivity'
import { thisDeviceName } from '../../features/settings/useThisDeviceName'
import { APP_CONFIG } from '../config'
import { useAuthStore } from './authStore'
import { tokenStorage } from './tokenStorage'
import { wireHttpAuth } from '../http/client'
import { toApiError } from '../../shared/errors'
import { Platform } from 'react-native'
import { useMessageStore } from '../../features/chat/messageStore'
import { useScheduledStore } from '../../features/chat/scheduledStore'
import { clearPersistedMessages } from '../../features/chat/persistence'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { setOwnPhone } from '../../shared/phone'
import { clearKeys } from '../crypto/keystore'
import { tNow } from '../i18n'
import { wipePreviousAccountData, onLocalSessionEnded } from './accountData'
import { rememberAccount, forgetAccount, switchAccount, prepareAddAccount, listAccounts, otherAccount, restoreParkedData } from './accounts'

/**
 * Phone-number sign-in with one-time codes and rotating refresh tokens, against the ExiWave backend
 * (/api/v1/auth/*). The refresh token is single-use; the backend returns it in the body and accepts
 * it back in `X-Refresh-Token`. Refresh is single-flight so two concurrent refreshes from one device
 * don't look like token theft.
 */
const MOBILE = { 'X-Client': 'mobile' } as const
const authUrl = (p: string) => `${APP_CONFIG.apiV1}/auth/${p}`

interface Envelope<T> { success: boolean; message: string; data: T; errorCode?: string }
export interface AuthResponse {
  token: string
  accessTokenExpiresAt: string
  refreshToken: string
  userId: string
  deviceId: string
  sessionId: string
  newAccount: boolean
  /** The account has a two-step PIN and this is a new phone: finish with verifyTwoStep(). */
  twoStep?: TwoStepRequired | null
}
export interface TwoStepRequired { challengeId: string; expiresAt: string; resetAvailableAt: string | null }
export interface OtpRequested {
  challengeId: string
  codeLength: number
  expiresInSeconds: number
  resendAfterSeconds: number
  delivered: boolean
}
export type RefreshResult = 'refreshed' | 'invalid' | 'unavailable'

const listeners = new Set<(e: 'signedIn' | 'signedOut') => void>()
export function onAuthEvent(fn: (e: 'signedIn' | 'signedOut') => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
const emit = (e: 'signedIn' | 'signedOut') => listeners.forEach((fn) => fn(e))

let inFlight: Promise<RefreshResult> | null = null
/** Bumped when the local session ends: a refresh that was already in flight must not sign back in. */
let sessionEpoch = 0
let refreshTimer: ReturnType<typeof setTimeout> | null = null

/**
 * Local chat history belongs to ONE account. Signing out keeps it on the phone (WhatsApp-style: log
 * out and back in with the same number → everything is still there); only a DIFFERENT account signing
 * in wipes the previous account's chats and keys before it can see anything.
 */
const OWNER_KEY = 'exiwave.local.owner'
async function adoptLocalData(userId: string) {
  let owner: string | null = null
  try { owner = await AsyncStorage.getItem(OWNER_KEY) } catch { /* ignore */ }
  if (owner && owner !== userId) {
    useMessageStore.getState().reset()
    useScheduledStore.getState().reset()
    await clearPersistedMessages().catch(() => {})
    await clearKeys(owner).catch(() => {})
    await wipePreviousAccountData().catch(() => {})
  }
  // 30 Dec: '' = the open account was parked (two accounts). If this account's chats were parked when it signed out
  // with the other one staying open, bring them back.
  if (owner === '') await restoreParkedData(userId).catch(() => {})
  try { await AsyncStorage.setItem(OWNER_KEY, userId) } catch { /* ignore */ }
}

async function apply(r: AuthResponse) {
  await adoptLocalData(r.userId)
  useAuthStore.getState().setSession({ token: r.token, userId: r.userId, deviceId: r.deviceId })
  await tokenStorage.save({ accessToken: r.token, refreshToken: r.refreshToken, userId: r.userId, deviceId: r.deviceId })
  scheduleProactiveRefresh()
}

/** Step 1: ask the backend to text a one-time code. Same response whether or not an account exists. */
export async function requestOtp(phoneNumber: string): Promise<OtpRequested> {
  try {
    const res = await axios.post<Envelope<OtpRequested>>(authUrl('otp/request'), { phoneNumber: phoneNumber.trim() },
      { headers: MOBILE, timeout: 20000 })
    return res.data.data
  } catch (e) {
    throw toApiError(e)
  }
}

/** Step 2: verify the code. Creates the account on first sign-in and opens a session on this device. */
export async function verifyOtp(phoneNumber: string, code: string): Promise<AuthResponse> {
  // Present THIS account's own device id (keyed by phone), not whatever account logged in last.
  const deviceId = await tokenStorage.deviceIdForAccount(phoneNumber)
  try {
    const res = await axios.post<Envelope<AuthResponse>>(authUrl('otp/verify'), {
      phoneNumber: phoneNumber.trim(),
      code: code.trim(),
      device: { name: deviceName(), platform: platform(), appVersion: APP_CONFIG.appVersion },
      ...(deviceId ? { deviceId } : {})
    }, { headers: MOBILE, timeout: 20000 })
    return await finishSignIn(phoneNumber, res.data.data)
  } catch (e) {
    throw toApiError(e)
  }
}

/** Open the session — unless the account asked for its two-step PIN first (then nothing is stored yet). */
async function finishSignIn(phoneNumber: string, r: AuthResponse): Promise<AuthResponse> {
  if (r.twoStep && !r.token) return r
  await apply(r)
  setOwnPhone(phoneNumber)
  await tokenStorage.rememberDevice(phoneNumber, r.deviceId)
  await rememberAccount({ userId: r.userId, phone: phoneNumber.trim(), name: '' }).catch(() => {})
  emit('signedIn')
  return r
}

/**
 * Switch to the other account on this phone (both stay signed in on the server).
 * 30 Dec (owner): straight into the other account — the app shows "Switching to …" instead of passing through the
 * "Continue with phone" screen. Only if that account really needs signing in again does the sign-in screen open.
 */
export async function switchToAccount(userId: string, label?: string | null): Promise<boolean> {
  const ok = await switchAccount(userId, () => endLocalSession(null, true, label ?? null), bootstrapSession)
  const st = useAuthStore.getState()
  if (st.status === 'switching') st.signOutLocal(ok ? tNow('auth.serverUnreachable') : null)
  return ok && useAuthStore.getState().status === 'signedIn'
}
/** Start signing in a second account; the current one is kept, ready to switch back to. */
export async function beginAddAccount(): Promise<void> {
  await prepareAddAccount(() => endLocalSession(null, true))
}

/** Two-step verification: finish signing in on this new phone with the account's 6-digit PIN. */
export async function verifyTwoStep(phoneNumber: string, challengeId: string, pin: string): Promise<AuthResponse> {
  try {
    const res = await axios.post<Envelope<AuthResponse>>(authUrl('two-step/verify'), { challengeId, pin }, { headers: MOBILE, timeout: 20000 })
    return await finishSignIn(phoneNumber, res.data.data)
  } catch (e) {
    throw toApiError(e)
  }
}

/** "Forgot PIN": returns when signing in without it becomes possible (7 days). */
export async function forgotTwoStep(challengeId: string): Promise<string> {
  try {
    const res = await axios.post<Envelope<{ resetAvailableAt: string }>>(authUrl('two-step/forgot'), { challengeId }, { headers: MOBILE, timeout: 20000 })
    return res.data.data.resetAvailableAt
  } catch (e) {
    throw toApiError(e)
  }
}

/**
 * 22 Dec: Forgot PIN on a new phone — a code to the account's recovery email (if it has one). Throws when there
 * is no recovery email (then the 7-day wait is the way).
 */
export async function forgotTwoStepByEmail(challengeId: string): Promise<{ maskedEmail: string; codeLength: number; resendAfterSeconds: number; delivered: boolean }> {
  try {
    const res = await axios.post<Envelope<{ maskedEmail: string; codeLength: number; resendAfterSeconds: number; delivered: boolean }>>(authUrl('two-step/forgot/email'), { challengeId }, { headers: MOBILE, timeout: 20000 })
    return res.data.data
  } catch (e) {
    throw toApiError(e)
  }
}

/** 22 Dec: with the emailed code, two-step verification is turned off and signing in finishes on this phone. */
export async function verifyTwoStepByEmail(phoneNumber: string, challengeId: string, code: string): Promise<AuthResponse> {
  try {
    const res = await axios.post<Envelope<AuthResponse>>(authUrl('two-step/forgot/email/verify'), { challengeId, code }, { headers: MOBILE, timeout: 20000 })
    return await finishSignIn(phoneNumber, res.data.data)
  } catch (e) {
    throw toApiError(e)
  }
}

/** Firebase Phone Auth: exchange Google's signed ID token for an ExiWave session (creates the account on first use). */
export async function signInWithFirebase(phoneNumber: string, idToken: string): Promise<AuthResponse> {
  const deviceId = await tokenStorage.deviceIdForAccount(phoneNumber)
  try {
    const res = await axios.post<Envelope<AuthResponse>>(authUrl('firebase/verify'), {
      idToken,
      device: { name: deviceName(), platform: platform(), appVersion: APP_CONFIG.appVersion },
      ...(deviceId ? { deviceId } : {})
    }, { headers: MOBILE, timeout: 20000 })
    return await finishSignIn(phoneNumber, res.data.data)
  } catch (e) {
    throw toApiError(e)
  }
}

/** Passkey sign-in (fingerprint / face / screen lock instead of an SMS code). Ends like OTP sign-in. */
export async function signInWithPasskey(phoneNumber: string): Promise<AuthResponse> {
  const { Passkey } = await import('react-native-passkey')
  const deviceId = await tokenStorage.deviceIdForAccount(phoneNumber)
  try {
    const opts = await axios.post<Envelope<{ challengeId: string; publicKey: Record<string, unknown> }>>(authUrl('passkeys/login/options'), { phoneNumber: phoneNumber.trim() }, { headers: MOBILE, timeout: 20000 })
    const credential = await Passkey.get(opts.data.data.publicKey as never)
    const res = await axios.post<Envelope<AuthResponse>>(authUrl('passkeys/login'), {
      challengeId: opts.data.data.challengeId, credential,
      device: { name: deviceName(), platform: platform(), appVersion: APP_CONFIG.appVersion },
      ...(deviceId ? { deviceId } : {})
    }, { headers: MOBILE, timeout: 20000 })
    return await finishSignIn(phoneNumber, res.data.data)
  } catch (e) {
    throw toApiError(e)
  }
}

async function performRefresh(): Promise<RefreshResult> {
  // Signed out by another phone during a chat transfer: wait for the transfer instead of asking again.
  if (heldSignOut !== undefined) return 'invalid'
  const epoch = sessionEpoch
  const { refreshToken } = await tokenStorage.load()
  if (!refreshToken) return 'invalid'
  try {
    const res = await axios.post<Envelope<AuthResponse>>(authUrl('refresh'), null,
      { headers: { ...MOBILE, 'X-Refresh-Token': refreshToken }, timeout: 15000 })
    if (!res.data.data?.token) return 'unavailable'
    // Signed out while this was on the wire: drop the new tokens instead of quietly signing back in.
    if (epoch !== sessionEpoch) return 'invalid'
    await apply(res.data.data)
    return 'refreshed'
  } catch (error) {
    if (epoch !== sessionEpoch) return 'invalid'
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      const code = (error.response.data as Envelope<unknown> | undefined)?.errorCode
      const notice = code === 'ACCOUNT_SUSPENDED'
        ? tNow('auth.suspended')
        : code === 'SESSION_REVOKED'
          ? tNow('auth.signedOut')
          : tNow('err.unauthenticated')
      // 30 Dec (owner): signing in on the new phone signs this one out — but this phone may be in the middle of
      // sending its chats (Settings → Transfer chats: the QR is on screen). Hold the sign-out until the transfer
      // ends; a suspension is never held.
      if (code !== 'ACCOUNT_SUSPENDED' && code !== 'ACCOUNT_TERMINATED' && [...signOutHolds()].some((h) => { try { return h() } catch { return false } })) {
        heldSignOut = notice
        if (refreshTimer) clearTimeout(refreshTimer)
        refreshTimer = null
        return 'invalid'
      }
      await endLocalSession(notice)
      return 'invalid'
    }
    return 'unavailable'
  }
}

export function refreshSession(): Promise<RefreshResult> {
  if (!inFlight) inFlight = performRefresh().finally(() => (inFlight = null))
  return inFlight
}

/** Refresh ahead of expiry so requests rarely hit a 401. */
export async function ensureFreshToken(): Promise<void> {
  const expiry = useAuthStore.getState().getTokenExpiry()
  if (expiry && expiry.getTime() - Date.now() < 60_000) await refreshSession()
}

function scheduleProactiveRefresh() {
  if (refreshTimer) clearTimeout(refreshTimer)
  const expiry = useAuthStore.getState().getTokenExpiry()
  if (!expiry) return
  const delay = Math.max(expiry.getTime() - Date.now() - 5 * 60_000, 30_000)
  refreshTimer = setTimeout(async () => {
    if ((await refreshSession()) === 'unavailable') refreshTimer = setTimeout(() => void refreshSession(), 30_000)
  }, Math.min(delay, 2_147_483_647))
}

/** Cold start: restore from the keystore, then refresh to validate. */
export async function bootstrapSession(): Promise<void> {
  const stored = await tokenStorage.load()
  const store = useAuthStore.getState()
  if (!stored.refreshToken) {
    store.signOutLocal(null)
    return
  }
  if (stored.accessToken && stored.userId && stored.deviceId) {
    store.setSession({ token: stored.accessToken, userId: stored.userId, deviceId: stored.deviceId })
  }
  // Launched with no network at all (Wi-Fi and data off, airplane mode): don't wait for a refresh that
  // can't happen — open with the saved session at once; the token is refreshed when the network is back
  // (TC-09). With a network, validate as before.
  const noNetwork = await Network.getNetworkStateAsync().then((s) => s.isConnected === false).catch(() => false)
  const result = noNetwork ? 'unavailable' : await refreshSession()
  if (noNetwork) {
    // Validate the saved session once the connection is back (a revoked session still signs out then).
    const off = onConnectivityRestored(() => { off(); void refreshSession().then((r) => { if (r === 'refreshed') scheduleProactiveRefresh() }) })
  }
  if (result === 'refreshed') emit('signedIn')
  else if (result === 'unavailable' && useAuthStore.getState().token) {
    emit('signedIn')
    scheduleProactiveRefresh()
  } else if (result === 'unavailable') {
    store.signOutLocal(tNow('auth.serverUnreachable'))
  }
}

/**
 * 30 Dec: something that must finish before a forced sign-out takes effect (the old phone sending its chats).
 * A hold returns true to keep the session open for now; the holder calls releaseHeldSignOut() when it is done.
 */
type SignOutHold = () => boolean
function signOutHolds(): Set<SignOutHold> {
  const g = globalThis as { __exiSignOutHolds?: Set<SignOutHold> }
  if (!g.__exiSignOutHolds) g.__exiSignOutHolds = new Set<SignOutHold>()
  return g.__exiSignOutHolds
}
export function registerSignOutHold(fn: SignOutHold): () => void {
  signOutHolds().add(fn)
  return () => { signOutHolds().delete(fn) }
}
/** undefined = nothing held; otherwise the notice to show on the sign-in screen once released. */
let heldSignOut: string | null | undefined = undefined
export function isSignOutHeld(): boolean { return heldSignOut !== undefined }
/** The held forced sign-out happens now (the transfer finished, failed or was cancelled). */
export async function releaseHeldSignOut(): Promise<void> {
  if (heldSignOut === undefined) return
  const notice = heldSignOut
  heldSignOut = undefined
  await endLocalSession(notice)
}

type BeforeSignOut = () => Promise<void> | void
/**
 * Created on first use, not at module load: push.ts registers its hook while it loads, and through the
 * import cycle session → messageStore → notifier → push that can happen BEFORE this file has finished
 * loading (a plain `const` Set was still undefined → "Cannot read property 'add' of undefined" at start-up).
 */
function beforeSignOutHooks(): Set<BeforeSignOut> {
  const g = globalThis as { __exiBeforeSignOut?: Set<BeforeSignOut> }
  if (!g.__exiBeforeSignOut) g.__exiBeforeSignOut = new Set<BeforeSignOut>()
  return g.__exiBeforeSignOut
}
export function registerBeforeSignOut(fn: BeforeSignOut): () => void {
  beforeSignOutHooks().add(fn)
  return () => { beforeSignOutHooks().delete(fn) }
}

export async function logout(): Promise<void> {
  for (const fn of [...beforeSignOutHooks()]) { try { await fn() } catch { /* best effort */ } }
  const { refreshToken } = await tokenStorage.load()
  if (refreshToken) {
    try {
      await axios.post(authUrl('logout'), null, { headers: { ...MOBILE, 'X-Refresh-Token': refreshToken }, timeout: 8000 })
    } catch { /* the server revokes on its own when the token expires */ }
  }
  // 30 Dec (owner): with two accounts on this phone, signing out of one opens the other — not the sign-in screen.
  const other = otherAccount(await listAccounts().catch(() => []), useAuthStore.getState().userId)
  if (other) {
    const label = other.name || other.phone
    const ok = await switchAccount(other.userId, () => endLocalSession(null, false, label), bootstrapSession).catch(() => false)
    const st = useAuthStore.getState()
    if (st.status === 'switching') st.signOutLocal(ok ? tNow('auth.serverUnreachable') : null)
    if (useAuthStore.getState().status === 'signedIn') {
      await useMessageStore.getState().hydrate().catch(() => {})
      void useMessageStore.getState().sync().catch(() => {})
    }
    return
  }
  await endLocalSession(null)
}

async function endLocalSession(notice: string | null, switching = false, switchTo?: string | null) {
  heldSignOut = undefined
  sessionEpoch++
  onLocalSessionEnded()
  if (refreshTimer) clearTimeout(refreshTimer)
  refreshTimer = null
  await tokenStorage.clearSession()
  if (!switching) { const uid = useAuthStore.getState().userId; if (uid) await forgetAccount(uid).catch(() => {}) }
  // Chats and keys stay on the phone for this account (see adoptLocalData): logging back in with the
  // same number restores everything instantly; a different account wipes them first.
  useMessageStore.getState().reset()
  // Switching accounts (switchTo given): no "signed out" in between, so the sign-in screen never flashes.
  if (switchTo !== undefined) useAuthStore.getState().beginSwitch(switchTo)
  else useAuthStore.getState().signOutLocal(notice)
  emit('signedOut')
}

function platform(): 'ANDROID' | 'IOS' | 'WEB' | 'OTHER' {
  if (Platform.OS === 'android') return 'ANDROID'
  if (Platform.OS === 'ios') return 'IOS'
  if (Platform.OS === 'web') return 'WEB'
  return 'OTHER'
}
function deviceName(): string {
  // "Android phone (Pixel 7, Android 14)" instead of "android device" in Linked devices.
  try { return thisDeviceName() } catch { return `${Platform.OS} device` }
}

wireHttpAuth({ ensureFresh: ensureFreshToken, refresh: refreshSession })

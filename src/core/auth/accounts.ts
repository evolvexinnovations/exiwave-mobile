import AsyncStorage from '@react-native-async-storage/async-storage'
import * as SecureStore from 'expo-secure-store'
import { tokenStorage } from './tokenStorage'
import { useAuthStore } from './authStore'

/**
 * Two accounts on one phone (WhatsApp): each account keeps its own sign-in, chats, keys and settings.
 * Only one is active at a time; switching parks the active account's local data under its user id and
 * brings the other one back, so nothing is lost or mixed. Encryption keys are already stored per
 * account by the keystore. Max 2, like WhatsApp.
 */
export const MAX_ACCOUNTS = 2
export type SavedAccount = { userId: string; phone: string; name: string }

const LIST_KEY = 'exi.accounts'
const OWNER_KEY = 'exiwave.local.owner'
const opts: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }
const slot = (uid: string, k: string) => `exi.acct.${uid.replace(/[^a-zA-Z0-9]/g, '')}.${k}`

/** Everything stored per account in AsyncStorage (zustand persist names + plain keys). */
export const PER_ACCOUNT_KEYS = [
  'exiwave-chat-extras', 'exiwave-chat-prefs', 'exiwave-broadcasts', 'exiwave-key-watch', 'exiwave-backup',
  'exiwave-status-archive', 'exiwave-live-location', 'exiwave-wallpaper', 'exiwave.status.privacy', 'exiwave.exi.turns',
  'exiwave.backup.nudgeSnoozedUntil', 'exiwave-call-reminders', 'calls', 'exi'
]

/** Keys that should move with an account (pure; tested). */
export function stashKey(uid: string, key: string): string { return `acct.${uid}.${key}` }

export async function listAccounts(): Promise<SavedAccount[]> {
  try { const raw = await SecureStore.getItemAsync(LIST_KEY, opts); return raw ? (JSON.parse(raw) as SavedAccount[]) : [] } catch { return [] }
}
async function saveList(list: SavedAccount[]) { await SecureStore.setItemAsync(LIST_KEY, JSON.stringify(list.slice(0, MAX_ACCOUNTS)), opts) }

/** 30 Dec: the account to open when this one signs out (the other saved one), if any (pure; tested). */
export function otherAccount(list: SavedAccount[], currentUserId: string | null | undefined): SavedAccount | null {
  return list.find((a) => a.userId !== currentUserId) ?? null
}

/** Called after every successful sign-in: remember this account in the list. */
export async function rememberAccount(a: SavedAccount): Promise<void> {
  const list = (await listAccounts()).filter((x) => x.userId !== a.userId)
  await saveList([a, ...list])
}
export async function updateAccountName(userId: string, name: string): Promise<void> {
  await updateAccountInfo(userId, { name })
}

/**
 * 30 Dec (owner: "when i change my number … number is not changing" on Settings → Accounts): the list keeps the
 * number from sign-in, so after Change number it must be updated too. The changed list, or null when nothing changed
 * (pure; tested).
 */
export function withAccountInfo(list: SavedAccount[], userId: string, info: { name?: string; phone?: string }): SavedAccount[] | null {
  const name = info.name?.trim() || undefined, phone = info.phone?.trim() || undefined
  const i = list.findIndex((x) => x.userId === userId)
  if (i < 0) return null
  const cur = list[i]
  const next = { ...cur, ...(name ? { name } : {}), ...(phone ? { phone } : {}) }
  if (next.name === cur.name && next.phone === cur.phone) return null
  return list.map((x, j) => (j === i ? next : x))
}
export async function updateAccountInfo(userId: string, info: { name?: string; phone?: string }): Promise<void> {
  const next = withAccountInfo(await listAccounts(), userId, info)
  if (next) await saveList(next)
}
export async function forgetAccount(userId: string): Promise<void> {
  await saveList((await listAccounts()).filter((x) => x.userId !== userId))
  for (const k of ['refresh', 'access', 'device']) await SecureStore.deleteItemAsync(slot(userId, k), opts).catch(() => {})
}

/** Park the active account: tokens to its slot, AsyncStorage data and chats under its id. */
async function park(uid: string): Promise<void> {
  const s = await tokenStorage.load()
  if (s.refreshToken) await SecureStore.setItemAsync(slot(uid, 'refresh'), s.refreshToken, opts)
  if (s.accessToken) await SecureStore.setItemAsync(slot(uid, 'access'), s.accessToken, opts)
  if (s.deviceId) await SecureStore.setItemAsync(slot(uid, 'device'), s.deviceId, opts)
  const pairs = await AsyncStorage.multiGet(PER_ACCOUNT_KEYS).catch(() => [] as readonly [string, string | null][])
  const keep = pairs.filter(([, v]) => v != null).map(([k, v]) => [stashKey(uid, k), v as string] as [string, string])
  if (keep.length) await AsyncStorage.multiSet(keep)
  await AsyncStorage.multiRemove(PER_ACCOUNT_KEYS).catch(() => {})
  const { stashMessages } = await import('../../features/chat/persistence')
  await stashMessages(uid).catch(() => {})
  await AsyncStorage.setItem(OWNER_KEY, '').catch(() => {})
}

/**
 * An account's parked chats and settings back into the main slot (no tokens). 30 Dec: also used when an account that
 * was signed out while the other one stayed open signs in again, so its chats come back as after a normal sign-out.
 */
export async function restoreParkedData(uid: string): Promise<void> {
  const pairs = await AsyncStorage.multiGet(PER_ACCOUNT_KEYS.map((k) => stashKey(uid, k))).catch(() => [] as readonly [string, string | null][])
  const back = pairs.filter(([, v]) => v != null).map(([k, v]) => [k.slice(stashKey(uid, '').length), v as string] as [string, string])
  if (back.length) await AsyncStorage.multiSet(back)
  await AsyncStorage.multiRemove(PER_ACCOUNT_KEYS.map((k) => stashKey(uid, k))).catch(() => {})
  const { restoreMessages } = await import('../../features/chat/persistence')
  await restoreMessages(uid).catch(() => {})
  await AsyncStorage.setItem(OWNER_KEY, uid).catch(() => {})
}

/** Bring an account back: its data first, then its tokens into the main slot. */
async function unpark(uid: string): Promise<boolean> {
  const refresh = await SecureStore.getItemAsync(slot(uid, 'refresh'), opts)
  if (!refresh) return false
  await restoreParkedData(uid)
  await tokenStorage.save({ refreshToken: refresh, accessToken: await SecureStore.getItemAsync(slot(uid, 'access'), opts), userId: uid, deviceId: await SecureStore.getItemAsync(slot(uid, 'device'), opts) })
  return true
}

/** Rehydrate every persisted store so screens show the newly active account's data. */
export async function rehydrateStores(): Promise<void> {
  const mods = await Promise.all([
    import('../../features/chat/chatExtras').then((m) => m.useChatExtras),
    import('../../features/chat/chatPrefs').then((m) => m.useChatPrefs),
    import('../../features/chat/broadcasts').then((m) => m.useBroadcasts),
    import('../../features/chat/keyWatch').then((m) => m.useKeyWatch),
    import('../../features/status/statusArchive').then((m) => m.useStatusArchive),
    import('../../features/chat/liveLocation').then((m) => m.useLiveShares),
    import('../../features/status/statusPrivacy').then((m) => m.useStatusPrivacy)
  ]).catch(() => [])
  type Persisted = { setState: (s: unknown, replace: true) => void; getInitialState: () => unknown; persist: { rehydrate: () => Promise<void> | void } }
  for (const st of mods as unknown as Persisted[]) { try { st.setState(st.getInitialState(), true); await st.persist.rehydrate() } catch { /* ignore */ } }
}

/**
 * Switch to the other saved account (no server sign-out: both stay signed in). Returns false when
 * that account needs signing in again.
 */
export async function switchAccount(targetUserId: string, endLocal: () => Promise<void>, bootstrap: () => Promise<void>): Promise<boolean> {
  const cur = useAuthStore.getState().userId
  if (cur === targetUserId) return true
  if (cur) await park(cur)
  await endLocal()
  const ok = await unpark(targetUserId)
  await rehydrateStores()
  if (ok) await bootstrap()
  return ok
}

/** "Add account": park the active one and go to sign-in; the new account becomes active after OTP. */
export async function prepareAddAccount(endLocal: () => Promise<void>): Promise<void> {
  const cur = useAuthStore.getState().userId
  if (cur) await park(cur)
  await endLocal()
  await rehydrateStores()
}

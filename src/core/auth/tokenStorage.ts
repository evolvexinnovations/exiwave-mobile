import * as SecureStore from 'expo-secure-store'

/**
 * The refresh token (30-day, rotating) lives in the iOS Keychain / Android Keystore. The access
 * token (1 h JWT) is kept too so a cold start can show cached screens before the first refresh.
 * The device id lets a reinstall re-bind to the same device record.
 */
const KEYS = {
  refresh: 'exi.refreshToken',
  access: 'exi.accessToken',
  userId: 'exi.userId',
  deviceId: 'exi.deviceId',
  // Maps a login identifier (phone/email) -> that account's device id, so switching accounts on one
  // phone reuses each account's OWN device record. Without this the app would hand the backend the
  // previous account's device id; the backend only reuses a device that belongs to the same user, so
  // it would mint a fresh device each switch and messages queued to the account's real device would
  // never be synced. See AuthService.resolveDevice.
  deviceMap: 'exi.deviceMap'
} as const

const accountKey = (identifier: string) => identifier.trim().toLowerCase().replace(/\s+/g, '')

const opts: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }

export interface StoredSession {
  refreshToken: string | null
  accessToken: string | null
  userId: string | null
  deviceId: string | null
}

export const tokenStorage = {
  async load(): Promise<StoredSession> {
    const [refreshToken, accessToken, userId, deviceId] = await Promise.all([
      SecureStore.getItemAsync(KEYS.refresh, opts),
      SecureStore.getItemAsync(KEYS.access, opts),
      SecureStore.getItemAsync(KEYS.userId, opts),
      SecureStore.getItemAsync(KEYS.deviceId, opts)
    ])
    return { refreshToken, accessToken, userId, deviceId }
  },
  async save(s: Partial<StoredSession>): Promise<void> {
    const ops: Promise<void>[] = []
    const put = (k: string, v: string | null | undefined) => {
      if (v === undefined) return
      ops.push(v === null ? SecureStore.deleteItemAsync(k, opts) : SecureStore.setItemAsync(k, v, opts))
    }
    put(KEYS.refresh, s.refreshToken)
    put(KEYS.access, s.accessToken)
    put(KEYS.userId, s.userId)
    put(KEYS.deviceId, s.deviceId)
    await Promise.all(ops)
  },
  /** Clears credentials but keeps the device id + per-account map, so re-signing-in reuses the device. */
  async clearSession(): Promise<void> {
    await Promise.all([
      SecureStore.deleteItemAsync(KEYS.refresh, opts),
      SecureStore.deleteItemAsync(KEYS.access, opts)
    ])
  },

  /**
   * The device id this account last used on this phone. Returns null for an account we've not seen,
   * so the backend issues it a fresh device. Falls back to the legacy single device id only on first
   * upgrade (no map yet) so an existing install keeps its current device.
   */
  async deviceIdForAccount(identifier: string): Promise<string | null> {
    const raw = await SecureStore.getItemAsync(KEYS.deviceMap, opts)
    if (!raw) return SecureStore.getItemAsync(KEYS.deviceId, opts)
    try {
      const map = JSON.parse(raw) as Record<string, string>
      return map[accountKey(identifier)] ?? null
    } catch {
      return null
    }
  },

  /** Remember which device id an account is bound to on this phone. */
  async rememberDevice(identifier: string, deviceId: string): Promise<void> {
    const raw = await SecureStore.getItemAsync(KEYS.deviceMap, opts)
    let map: Record<string, string> = {}
    try {
      map = raw ? (JSON.parse(raw) as Record<string, string>) : {}
    } catch {
      map = {}
    }
    map[accountKey(identifier)] = deviceId
    await SecureStore.setItemAsync(KEYS.deviceMap, JSON.stringify(map), opts)
  }
}

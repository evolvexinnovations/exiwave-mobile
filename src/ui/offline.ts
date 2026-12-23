/**
 * Pure: is the phone offline? Only when Android says there is no network at all. "Connected but the
 * internet check failed" (isInternetReachable false) is NOT offline: on many phones that check fails
 * on mobile data / 5G, with Private DNS or a VPN, while ExiWave works fine — it showed a wrong
 * "You're offline". Unknown states count as online so nothing flashes at start.
 */
export function isOffline(net: { isConnected?: boolean | null; isInternetReachable?: boolean | null } | null | undefined): boolean {
  return !!net && net.isConnected === false
}

/** How long the green "Back online" notice stays after the connection returns. */
export const BACK_ONLINE_MS = 2500

/**
 * Pure: what the connectivity strip shows. `wasOffline` = the last state we showed was offline.
 * offline → 'offline'; offline → online → 'back' (a short "Back online", then hidden); otherwise hidden.
 * The app starting online never flashes "Back online".
 */
export function connectivityBanner(wasOffline: boolean, offline: boolean): 'offline' | 'back' | 'none' {
  if (offline) return 'offline'
  return wasOffline ? 'back' : 'none'
}

/** Pure: the message under the phone field, or null. Shown once the person has typed enough to judge. */
export function phoneHint(national: string, ok: boolean, expectedDigits = 10): 'tooLong' | 'invalid' | null {
  const digits = national.replace(/\D/g, '')
  if (!digits.length || ok) return null
  if (digits.length > expectedDigits) return 'tooLong'
  if (digits.length === expectedDigits) return 'invalid'
  return null
}

import { redirectWakePath } from '../features/exi/wakeIntent'

/**
 * Links the system hands to the app, before expo-router navigates:
 *  - Google's sign-in redirect (…:/oauth2redirect?code=…, from linking Google Drive) is consumed by the sign-in
 *    itself; it is not a screen. Stay where we are (or, if the app was restarted meanwhile, open Chat backup)
 *    instead of showing "Unmatched Route" (15 Dec).
 *  - "Hey Exi" while the app is open: show the floating Exi panel over the current screen.
 *  - Every other link is unchanged.
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  try {
    if (/(^|[/:])oauth2redirect(\b|\/|\?|$)/i.test(path ?? '')) return initial ? '/settings/backup' : null
  } catch { /* fall through */ }
  return redirectWakePath({ path, initial })
}

import { useEffect } from 'react'
import * as ScreenCapture from 'expo-screen-capture'
import { useAppPrefs } from './prefs/appPrefs'

/**
 * Screenshot / screen-recording restriction (Android FLAG_SECURE; iOS blanks the capture). Applied
 * while a protected screen is mounted: profile photos, contact info, chats and status. Users can
 * turn it off in Settings → Privacy ("Block screenshots"); default on.
 */
/** `force`: always block (view-once media), whatever the setting says. */
export function useScreenGuard(tag: string, force = false): void {
  const on = useAppPrefs((s) => s.blockScreenshots) || force
  useEffect(() => {
    if (!on) return
    let active = true
    ScreenCapture.preventScreenCaptureAsync(tag).catch(() => {})
    return () => { active = false; void ScreenCapture.allowScreenCaptureAsync(tag).catch(() => {}); void active }
  }, [on, tag])
}

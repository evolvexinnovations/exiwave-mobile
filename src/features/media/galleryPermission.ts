import { PermissionsAndroid, Platform, type Permission } from 'react-native'
// SDK 57: the permission helpers live in the legacy entry (the main one throws at runtime).
import * as MediaLibrary from 'expo-media-library/legacy'

/**
 * Gallery access for ExiWave's own photo / video grids (status "Recents", chat wallpaper).
 *
 * Seen on an iQOO / Android 15 phone (1 Dec, TC-384 / TC-308 / TC-310 / TC-312): photos and videos were allowed
 * ("Allow all"), yet both grids kept saying "Allow ExiWave to see your photos". expo-media-library's
 * photo/video-only check did not work on that build, and its fallback asks for ALL media types — including
 * music & audio. Refusing audio (nobody needs it for a photo grid) made the whole answer "not allowed".
 *
 * On Android this now reads and asks for exactly the permissions the grid needs, through React Native's own
 * PermissionsAndroid (no media-library call involved):
 *   - Android 13+: READ_MEDIA_IMAGES and/or READ_MEDIA_VIDEO; never READ_MEDIA_AUDIO.
 *   - Android 14+: "Allow limited access" (READ_MEDIA_VISUAL_USER_SELECTED) counts as limited access.
 *   - Android 12 and older: READ_EXTERNAL_STORAGE.
 * iOS keeps expo-media-library.
 */
import { androidGalleryPermissions, galleryPermissionFrom, USER_SELECTED, type GalleryKind, type GalleryPermission } from './galleryPermissionRules'
export type { GalleryKind, GalleryPermission } from './galleryPermissionRules'

async function check(p: string): Promise<boolean> {
  try { return await PermissionsAndroid.check(p as Permission) } catch { return false }
}

/** Read (and with `ask`, request) gallery access for these kinds. Never asks for music & audio. */
export async function galleryPermission(kinds: GalleryKind[], ask: boolean): Promise<GalleryPermission> {
  if (Platform.OS !== 'android') {
    const p = ask ? await MediaLibrary.requestPermissionsAsync(false) : await MediaLibrary.getPermissionsAsync(false)
    const priv = p.accessPrivileges === 'limited' ? 'limited' : p.granted ? 'all' : 'none'
    return { granted: p.granted || priv === 'limited', canAskAgain: p.canAskAgain !== false, accessPrivileges: priv }
  }
  const sdk = Number(Platform.Version) || 0
  const needed = androidGalleryPermissions(kinds, sdk)
  const all = sdk >= 34 ? [...needed, USER_SELECTED] : needed
  const read = async () => Object.fromEntries(await Promise.all(all.map(async (p) => [p, await check(p)] as const))) as Record<string, boolean>
  let granted = await read()
  let now = galleryPermissionFrom(needed, granted, sdk)
  if (now.granted || !ask) return now
  let blocked = false
  try {
    // Android shows ONE "photos and videos" dialog for these (with "Allow limited access" on 14+).
    const res = await PermissionsAndroid.requestMultiple(needed as Permission[])
    blocked = Object.values(res).some((r) => r === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN)
  } catch (e) {
    console.warn('[gallery] permission request failed', e)
  }
  granted = await read()
  now = galleryPermissionFrom(needed, granted, sdk, blocked)
  return now
}

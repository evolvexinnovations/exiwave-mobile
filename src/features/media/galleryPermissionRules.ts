// Pure (no React Native): which Android permissions ExiWave's photo / video grids need, and what they allow.
// Used by galleryPermission.ts; tested in test/r1201-qa348.test.ts.

export type GalleryKind = 'photo' | 'video'
export type GalleryPermission = { granted: boolean; canAskAgain: boolean; accessPrivileges: 'all' | 'limited' | 'none' }

const IMAGES = 'android.permission.READ_MEDIA_IMAGES'
const VIDEO = 'android.permission.READ_MEDIA_VIDEO'
export const USER_SELECTED = 'android.permission.READ_MEDIA_VISUAL_USER_SELECTED'
const STORAGE = 'android.permission.READ_EXTERNAL_STORAGE'

/** The Android permissions a grid of these kinds needs, for this Android version. */
export function androidGalleryPermissions(kinds: GalleryKind[], sdk: number): string[] {
  if (sdk < 33) return [STORAGE]
  const out: string[] = []
  if (kinds.includes('photo')) out.push(IMAGES)
  if (kinds.includes('video')) out.push(VIDEO)
  return out.length ? out : [IMAGES]
}

/**
 * What the grid may show, from Android's answers. `granted`: permission → is it granted; `blocked`: Android won't
 * show the dialog again for one of the needed permissions (only known right after asking).
 */
export function galleryPermissionFrom(needed: string[], granted: Record<string, boolean>, sdk: number, blocked = false): GalleryPermission {
  if (needed.every((p) => granted[p])) return { granted: true, canAskAgain: true, accessPrivileges: 'all' }
  // Android 14+: "Allow limited access" grants only the "selected photos" permission.
  if (sdk >= 34 && granted[USER_SELECTED]) return { granted: true, canAskAgain: true, accessPrivileges: 'limited' }
  return { granted: false, canAskAgain: !blocked, accessPrivileges: 'none' }
}

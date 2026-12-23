// Photos permission on Android 14+ (3 Dec, seen on an iQOO / Android 15 phone).
//
// expo-screen-capture's library manifest declares READ_MEDIA_IMAGES with android:maxSdkVersion="33". The manifest
// merger carries that limit into the app, so on Android 14+ ExiWave had no photos permission at all: the dialog's
// "Allow all" granted only READ_MEDIA_VIDEO (+ "selected photos"), every gallery grid showed videos only and the
// status picker said "ExiWave can see only some of your photos".
//
// This keeps READ_MEDIA_IMAGES (and READ_MEDIA_VIDEO) declared for every Android version by removing any
// min/maxSdkVersion a library adds (tools:remove). No new permission is added — expo-media-library already asks
// for it; it just works on 14+ again.
const { withAndroidManifest } = require('expo/config-plugins')

const KEEP = ['android.permission.READ_MEDIA_IMAGES', 'android.permission.READ_MEDIA_VIDEO']

/** Pure: the manifest with KEEP declared once each, with no SDK limits (also from libraries). */
function keepPhotoPermissions(manifest) {
  const root = manifest.manifest
  root.$ = root.$ || {}
  if (!root.$['xmlns:tools']) root.$['xmlns:tools'] = 'http://schemas.android.com/tools'
  const perms = (root['uses-permission'] = root['uses-permission'] || [])
  for (const name of KEEP) {
    const same = perms.filter((p) => p.$ && p.$['android:name'] === name)
    const entry = same[0] || { $: { 'android:name': name } }
    if (!same.length) perms.push(entry)
    // Duplicates in the app manifest would be merged anyway; keep one.
    for (const extra of same.slice(1)) perms.splice(perms.indexOf(extra), 1)
    delete entry.$['android:maxSdkVersion']
    delete entry.$['android:minSdkVersion']
    entry.$['tools:remove'] = 'android:maxSdkVersion,android:minSdkVersion'
  }
  return manifest
}

module.exports = function withPhotoPermission(config) {
  return withAndroidManifest(config, (c) => {
    c.modResults = keepPhotoPermissions(c.modResults)
    return c
  })
}
module.exports.keepPhotoPermissions = keepPhotoPermissions

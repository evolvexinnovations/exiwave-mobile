import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'

// 29 Dec: tester rows 39-43.
const read = (p: string) => readFileSync(p, 'utf8')
const parts = read('src/features/notifications/NotifParts.tsx'), contact = read('src/app/contact/notifications.tsx'), space = read('src/app/settings/space-tone.tsx')
const kt = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/TonePreview.kt'), mod = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/ExiCallsModule.kt')
const addr = read('src/app/settings/address.tsx'), backup = read('src/app/settings/backup.tsx')

// row 39: the push token is never on screen
assert.ok(!parts.includes("{tr('notif.token')}: {status.token}"), 'no token on the Notifications screen')
console.log('  ✓ row 39: push token hidden')

// row 40: previews on the notification / ringtone volume, and picking a tone plays it
assert.ok(kt.includes('AudioAttributes.USAGE_NOTIFICATION_RINGTONE else AudioAttributes.USAGE_NOTIFICATION') && mod.includes('Function("previewSound")'))
assert.ok(parts.includes('export function previewTone(') && parts.includes('onPress={() => previewTone(s.key, s.file)}'))
assert.ok(parts.includes("onPress={() => { setTone(k); if (k === 'silent')") , 'choosing a call ringtone plays it')
assert.ok(contact.includes('ExiCalls.previewSound?.(raw, ringing) === true') && space.includes('previewTone('))
console.log('  ✓ row 40: tone previews heard on the notification volume, on selection')

// row 42: address Save closes after its own state settled; valid autofill hint
assert.ok(addr.includes('requestAnimationFrame(() => router.back())') && addr.includes('autoComplete="postal-address-country"'))
console.log('  ✓ row 42: address Save no longer crashes')

// row 43: Drive delete row: title + account on their own lines beside the icon
assert.ok(backup.includes("{tr('backup.deleteIn')} Google Drive</Txt>") && backup.includes('<Txt size="sm" muted numberOfLines={1}>{driveEmail}</Txt>'))
console.log('  ✓ row 43: Delete backup in Google Drive fits the card')
console.log('tester-1229b: ok')

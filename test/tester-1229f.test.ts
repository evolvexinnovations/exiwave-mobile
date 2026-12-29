import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = (p: string) => readFileSync(p, 'utf8')
const contact = read('src/app/contact/[id].tsx'), nt = read('src/app/contact/notifications.tsx')
const kt = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/TonePreview.kt')
// Row 64: no Groups in common for a business
assert.ok(contact.includes("{!business && (<>\n        {/* Groups in common"), 'groups in common hidden')
// Rows 65–67: previews heard on a silent phone (media stream), phone ringtone previews too
assert.ok(kt.includes('AudioAttributes.USAGE_MEDIA') && kt.includes('am.ringerMode != AudioManager.RINGER_MODE_NORMAL'), 'silent → media')
assert.ok(kt.includes('name == "system_ringtone"'), 'phone ringtone')
assert.ok(nt.includes("value === 'default' ? 'sysring'") && nt.includes("ToastAndroid.show(silentHint"), 'ring default + silent hint')
// Row 68: Reset is a button
assert.ok(!nt.includes("textDecorationLine: 'underline' }}>{rc('rcon.nt.reset')") && nt.includes('borderRadius: 26, backgroundColor: BRAND.purple') && nt.includes('<ToneWave active={playing}'), 'reset button')
console.log('tester-1229f ok')

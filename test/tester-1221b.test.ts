import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { pinchZoom, zoomLabel } from '../src/features/camera/cameraModel'
import { scrollToReveal } from '../src/ui/keyboardMath'
import { lkStrings } from '../src/core/i18n/extra/look1221'

// 21 Dec 2026 tester round, rows 4, 6, 7, 8, 9, 10.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

{
  const menu = read('src/app/(tabs)/index.tsx')
  const items = menu.slice(menu.indexOf('function HomeMenu('), menu.indexOf('return (', menu.indexOf('function HomeMenu(')))
  assert.ok(!/menu\.newCircle|par\('par\.ch\.title'\)/.test(items), 'no New Circle / Channels in the + menu')
  // 23 Dec (tester row 9): New Group left this menu (Groups tab ⋮ → Create Group).
  assert.ok(!items.includes("tr('menu.newGroup')"))
  for (const k of ["par('par.bc.title')", "par('par.cl.create')", "tr('more.contacts')", "tr('menu.linkedDevices')", "tr('menu.starred')", "o4m('o4.inv.menu')"]) assert.ok(items.includes(k), k)
  ok('row 4: (+) menu has no New Circle or Channels; Broadcasts, Call link, Contacts, Linked devices, Starred, Invite stay')
}
{
  assert.strictEqual(pinchZoom(0, 100, 200), 0.5)
  assert.strictEqual(pinchZoom(0.5, 200, 100), 0.25)
  assert.strictEqual(pinchZoom(0.9, 100, 400), 1)
  assert.strictEqual(pinchZoom(0.1, 100, 10), 0)
  assert.strictEqual(pinchZoom(0.3, 0, 100), 0.3)
  assert.strictEqual(zoomLabel(0), '1.0×'); assert.strictEqual(zoomLabel(1), '8.0×')
  const cam = read('src/features/camera/InAppCamera.tsx')
  assert.match(cam, /zoom=\{zoom\}/)
  assert.match(cam, /\{\.\.\.pinch\.panHandlers\}/)
  assert.match(cam, /onVideoNote && \(/)
  assert.match(read('src/app/chat/[id].tsx'), /onVideoNote=\{\(\) => \{ setCameraFor\(null\); setTimeout\(\(\) => setVideoNoteOpen\(true\), 450\)/)
  ok('row 6: pinch-to-zoom in the camera (0…max, with a 1.0×–8.0× label) and a "Video note" mode that opens the round recorder')
}
{
  assert.strictEqual(scrollToReveal({ fieldTop: 600, fieldHeight: 50, windowHeight: 800, keyboard: 300, margin: 24 }), 174)
  assert.strictEqual(scrollToReveal({ fieldTop: 200, fieldHeight: 50, windowHeight: 800, keyboard: 300, margin: 24 }), 0)
  const prof = read('src/app/settings/profile.tsx')
  assert.match(prof, /<KeyboardAwareScroll contentContainerStyle=/)
  assert.ok(!/<ScrollView/.test(prof))
  ok('row 7: Edit Profile keeps the Name / About field above the keyboard (room added, field scrolled into view)')
}
{
  const wake = read('src/features/exi/wake.ts')
  assert.match(wake, /Alert\.alert\(lkNow\('lk\.ov\.title'\), lkNow\('lk\.ov\.body'\)/)
  assert.match(wake, /Linking\.openSettings\(\)/)
  for (const l of ['en', 'te', 'ta', 'hi'] as const) assert.match(lkStrings[l]['lk.ov.body'] ?? '', /Allow restricted settings/)
  ok('row 8: before "Display over other apps", explain Android\'s "Allow restricted settings" step with a button to App info')
}
{
  const wp = read('src/app/wallpaper.tsx')
  assert.ok(!/\n    router\.back\(\)\n/.test(wp), 'no instant router.back() after closing the preview window')
  assert.match(wp, /setTimeout\(\(\) => \{ if \(router\.canGoBack\(\)\) router\.back\(\); else router\.replace/)
  assert.match(wp, /export const MODAL_CLOSE_MS = 450/)
  ok('row 9: after Set wallpaper, leave the screen only once the preview window has closed')
}
{
  const ed = read('src/features/wallpaper/WallpaperEditor.tsx')
  for (const x of ['onStartShouldSetPanResponderCapture', 'onMoveShouldSetPanResponderCapture', 'onPanResponderTerminationRequest: () => false', 'onShouldBlockNativeResponder: () => true']) assert.ok(ed.includes(x), x)
  ok('row 10: the wallpaper preview keeps hold of a two-finger pinch')
}
console.log(`\ntester-1221b: ${n} checks passed`)
{
  const { callDenialKey, lkStrings: S } = require('../src/core/i18n/extra/look1221') as typeof import('../src/core/i18n/extra/look1221')
  assert.strictEqual(callDenialKey('SELECTED_ONLY'), 'lk.cd.selected')
  assert.strictEqual(callDenialKey('UNAVAILABLE'), 'lk.cd.generic')
  assert.strictEqual(callDenialKey(undefined), 'lk.cd.generic')
  assert.match(S.en['lk.cd.selected'] ?? '', /only accept calls from selected contacts/)
  for (const l of ['te', 'ta', 'hi'] as const) for (const k of ['lk.cd.selected', 'lk.cd.contacts', 'lk.cd.nobody', 'lk.cd.notNow', 'lk.cd.youBlocked', 'lk.cd.generic'] as const) assert.ok(S[l][k], l + k)
  const store = read('src/core/calls/callStore.ts')
  assert.match(store, /const refused = privacyRefusal\(e\)/)
  assert.match(store, /lkNow\(callDenialKey\(refused\)\)/)
  ok('row 11: a refused call says why ("only accepts calls from selected contacts…") in 4 languages; a block stays hidden')
}
{
  const sec = read('src/features/settings/SettingsSections.tsx')
  assert.ok(!sec.includes("label={tr('settings.editProfile')}"))
  ok('row 12: no Edit profile row on the Account page (the Settings profile card opens it)')
{
  // Row 13: Username directly in Edit Profile, right below Name, saved with the profile.
  const prof = read('src/app/settings/profile.tsx')
  const nameAt = prof.indexOf("label={tr('profile.name')}"), unAt = prof.indexOf('<UsernameField edit={unEdit} />')
  assert.ok(nameAt > 0 && unAt > nameAt && unAt < prof.indexOf("label={tr('profile.about')") , 'username right below name')
  assert.ok(prof.includes('if (unEdit.dirty && !unEdit.canSave)') && prof.includes('await unEdit.save()'), 'saved with the profile, blocked when invalid/taken')
  const ue = read('src/features/profile/usernameEdit.tsx')
  assert.ok(ue.includes('usernameApi.available(n)') && ue.includes('usernameApi.set(u)') && ue.includes("queryKey: ['me']"))
  assert.ok(read('src/app/settings/username.tsx').includes('useUsernameEdit()'), 'old screen shares the same logic')
  ok('row 13: Username field in Edit Profile below Name')
}
}
console.log(`tester-1221b (rows 11-12): ok`)

import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

// 15 Dec tester sheet.
const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8')

// TC3: one Decline + one Accept on the incoming call screen (no slide handle with a third call icon).
const ov = src('features/calls/CallOverlay.tsx')
assert.ok(!ov.includes('<SwipeToAnswer') && !ov.includes('function SwipeToAnswer'))
// 21 Dec (tester row 16): voice and video incoming calls are separate screens — each has exactly one of each.
for (const fn of ['function IncomingVoiceCall()', 'function IncomingVideoCall()']) {
  const body = ov.slice(ov.indexOf(fn), ov.indexOf('\n}\n', ov.indexOf(fn)))
  assert.equal((body.match(/label=\{tr\('call\.accept'\)\}/g) ?? []).length, 1, fn)
  assert.equal((body.match(/label=\{tr\('call\.decline'\)\}/g) ?? []).length, 1, fn)
}
assert.equal((ov.match(/label=\{tr\('call\.accept'\)\}/g) ?? []).length, 2)

// TC4: the official ExiWave chat has no message box.
const chat = src('app/chat/[id].tsx')
assert.match(chat, /\{isOfficial \? <OfficialOnlyNotice \/> : sendLocked \? <AdminsOnlyNotice \/>/)
const notice = src('features/official/OfficialOnlyNotice.tsx')
assert.ok(notice.includes("en: 'Only ExiWave can send messages.'"))
for (const l of ['te', 'ta', 'hi']) assert.match(notice, new RegExp(`\\b${l}: '`))
// ...and unreadable leftovers from older builds are dropped, never shown as "Waiting for this message".
const store = src('features/chat/messageStore.ts')
assert.match(store, /const stuck = \(data\[officialKey\] \?\? \[\]\)\.filter\(\(m\) => m\.undecryptable\)/)
assert.match(store, /env\.senderId !== OFFICIAL_ACCOUNT_ID && !CONTROL_TYPES\.has/)

// TC5: the official account is never offered as a group member.
// 21 Dec: both now pick through peoplePickerModel.candidates(…, OFFICIAL_ACCOUNT_ID) (Add members uses PeoplePicker).
assert.match(src('app/new-group.tsx'), /candidates\(contacts, \[\], OFFICIAL_ACCOUNT_ID\)/)
assert.match(src('features/contacts/PeoplePicker.tsx'), /candidates\(contacts, exclude, OFFICIAL_ACCOUNT_ID\)/)
assert.match(src('app/group/[id].tsx'), /<PeoplePicker visible=\{visible\} exclude=\{existing\}/)
// TC7: listen to a voice status before posting.
import('../src/features/status/voicePreviewModel').then(({ nextSpeed, speedLabel, clock, seekTarget }) => {
  assert.deepEqual([nextSpeed(1), nextSpeed(1.5), nextSpeed(2)], [1.5, 2, 1])
  assert.equal(speedLabel(1), '1.0×')
  assert.deepEqual([clock(7), clock(65.9), clock(-3), clock(NaN)], ['00:07', '01:05', '00:00', '00:00'])
  assert.equal(seekTarget(50, 100, 7), 3.5)
  assert.equal(seekTarget(150, 100, 7), 7)
  assert.equal(seekTarget(-5, 100, 7), 0)
  assert.equal(seekTarget(10, 0, 7), 0)
  const compose = src('features/status/ComposeStatus.tsx')
  assert.match(compose, /<VoiceStatusPreview uri=\{media\.uri\}/)
  const vp = src('features/status/VoiceStatusPreview.tsx')
  for (const k of ['sv15.play', 'sv15.pause', 'sv15.again', 'sv15.use', 'sv15.speed']) assert.ok(vp.includes(`'${k}'`), k)
  // TC8: "Choose a song" opens the in-app library (no jump to the phone's folders on open).
  const extras = src('features/status/StatusExtras.tsx')
  assert.ok(!/if \(visible && !song\) void pickSong\(\)/.test(extras), 'no auto file picker')
  assert.match(extras, /<SongLibrary onPick=/)
  const lib = src('features/status/SongLibrary.tsx')
  for (const k of ['sl15.search', 'sl15.all', 'sl15.preview', 'sl15.fromPhone']) assert.ok(lib.includes(`'${k}'`), k)
  assert.match(src('modules/music.ts'), /apiGet<MusicLibrary>\('\/music'/)
  console.log('tester-1215 (TC7/TC8): ok')
})

// 15 Dec round 2.
import('../src/features/editor/editModel').then(({ pinchStep, rotateOverlay, scaleOverlay }) => {
  // TC9: two fingers resize and turn a sticker.
  assert.deepEqual(pinchStep({ dist: 100, angle: 0 }, { dist: 150, angle: 0 }), { scale: 1.5, turn: 0 })
  assert.deepEqual(pinchStep({ dist: 100, angle: 10 }, { dist: 100.5, angle: 10.3 }), { scale: 1, turn: 0 }, 'still hand: no jitter')
  assert.equal(pinchStep({ dist: 100, angle: 170 }, { dist: 100, angle: -170 }).turn, 20, 'wraps across 180°')
  const st = { type: 'image' as const, id: 's', uri: 'x', w: 0.3, aspect: 1, x: 0.5, y: 0.5 }
  assert.equal((scaleOverlay(st, 2) as typeof st).w, 0.6)
  assert.equal((rotateOverlay(st, 30) as typeof st & { rotation: number }).rotation, 30)
  assert.equal((rotateOverlay({ ...st, rotation: 170 }, 20) as typeof st & { rotation: number }).rotation, -170)
  const canvas = src('features/editor/EditCanvas.tsx')
  assert.match(canvas, /onPanResponderTerminationRequest: \(\) => false/, 'a pinch is never taken over by the screen')
  assert.match(canvas, /const target = d\.id \?\? \(dist > 0 \? L\.selectedId : null\)/, 'pinch anywhere resizes the selected sticker')
  // TC10: Notifications from Contact info and Group info, with tone previews.
  assert.match(src('app/contact/[id].tsx'), /pathname: '\/contact\/notifications', params: \{ id: id!, name, kind: 'direct', \.\.\.\(number \? \{ number \} : \{\}\) \}/)
  assert.match(src('app/contact/[id].tsx'), /\{nt\('nt15\.rowHint'\)\}/, 'own card with the subtitle (owner mockup)')
  assert.match(src('app/group/[id].tsx'), /pathname: '\/contact\/notifications', params: \{ id: id!, name: group\.data\?\.name \?\? '', kind: 'group' \}/)
  const nt = src('app/contact/notifications.tsx')
  assert.match(nt, /preview\.play\('tone', previewSoundFor\('tone', v, chat\)\)/)
  assert.match(nt, /preview\.play\('ring', previewSoundFor\('ring', v, chat\)\)/)
  for (const k of ['nt15.msgTitle', 'nt15.callTitle', 'nt15.play', 'nt15.vibrate', 'nt15.only', 'nt15.onlyHint']) assert.ok(nt.includes(`'${k}'`), k)
  // TC11: "Choose from gallery" is the first thing on the wallpaper screen.
  const wp = src('app/wallpaper.tsx')
  assert.ok(wp.indexOf("accessibilityLabel={w('wallpaper.gallery')}") < wp.indexOf('{tabs.map((tb) => <Chip'), 'gallery button above the tabs')
  console.log('tester-1215 (round 2): ok')
})

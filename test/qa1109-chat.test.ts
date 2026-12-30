import assert from 'node:assert'
import { keyboardTop, coveredBy, typingDotLift, micStartPlan, hasActions, canDeleteForEveryone } from '../src/features/chat/qa1109Model'
import { beginSystemDialog, endSystemDialog, systemDialogActive, withSystemDialog, resetSystemDialogs, SYSTEM_DIALOG_GRACE_MS, SYSTEM_DIALOG_MAX_MS } from '../src/features/security/systemDialogs'
import { lockOnResume } from '../src/features/security/appLockModel'
import { readFileSync } from 'node:fs'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

async function main() {
  // ---- 57: message box above the keyboard (Android 15+ edge-to-edge)
  // Screen 800 dp, nav bar 48 dp, keyboard 300 dp tall (above the nav bar). Container ends at 752.
  const edgeToEdgeBuggy = keyboardTop({ screenY: 800, height: 300 }, 800, 48) // RN reports the screen bottom
  assert.strictEqual(edgeToEdgeBuggy, 452)
  assert.strictEqual(coveredBy(752, edgeToEdgeBuggy), 300)
  ok('edge-to-edge: the keyboard top comes from its height when RN reports the screen bottom, so the box is lifted by 300 dp')
  // Older Android: the window shrinks; container already ends at the keyboard top → no extra padding.
  const resized = keyboardTop({ screenY: 452, height: 300 }, 800, 48)
  assert.strictEqual(resized, 452)
  assert.strictEqual(coveredBy(452, resized), 0)
  ok('phones whose window still resizes get no double padding')
  assert.strictEqual(keyboardTop({ screenY: 500 }, 800, 48), 500)
  assert.strictEqual(keyboardTop({ height: 300 }, 800, 48), 452)
  assert.strictEqual(keyboardTop({}, 800, 48), null)
  assert.strictEqual(coveredBy(752, null), 0)
  assert.strictEqual(coveredBy(Number.NaN, 400), 0)
  ok('missing or broken keyboard numbers never produce a wrong inset')

  // ---- 46: typing dots rise one after another and rest between
  for (let i = 0; i < 3; i++) for (let k = 0; k <= 100; k++) { const v = typingDotLift(k / 100, i); assert.ok(v >= 0 && v <= 1) }
  assert.ok(typingDotLift(0.2, 0) > 0.9)                 // first dot at the top
  assert.strictEqual(typingDotLift(0.2, 2), 0)          // third dot not yet
  assert.ok(typingDotLift(0.56, 2) > 0.9)               // third dot later
  assert.ok(Math.abs(typingDotLift(0, 0) - typingDotLift(1, 0)) < 1e-9) // loops smoothly
  ok('the three typing dots animate in turn and loop without a jump')

  // ---- 55: mic after the permission prompt
  assert.strictEqual(micStartPlan(false, true, true), 'denied')
  assert.strictEqual(micStartPlan(true, true, false), 'handsFree') // prompt ended the hold: record hands-free anyway
  assert.strictEqual(micStartPlan(true, false, true), 'hold')
  assert.strictEqual(micStartPlan(true, false, false), 'abort')   // let go before the recorder started
  ok('after allowing the mic the recording starts (hands-free); a hold released early records nothing')

  resetSystemDialogs()
  const t0 = 1_000_000
  assert.ok(!systemDialogActive(t0))
  beginSystemDialog(t0)
  assert.ok(systemDialogActive(t0 + 5000))
  endSystemDialog(t0 + 6000)
  assert.ok(systemDialogActive(t0 + 6000 + SYSTEM_DIALOG_GRACE_MS - 1))
  assert.ok(!systemDialogActive(t0 + 6000 + SYSTEM_DIALOG_GRACE_MS + 1))
  beginSystemDialog(t0)
  assert.ok(!systemDialogActive(t0 + SYSTEM_DIALOG_MAX_MS + 1)) // a forgotten picker doesn't disable the lock
  resetSystemDialogs()
  let seen = false
  await withSystemDialog(async () => { seen = systemDialogActive(Date.now()) })
  assert.ok(seen && systemDialogActive(Date.now()))
  await withSystemDialog(async () => { throw new Error('x') }).catch(() => {})
  resetSystemDialogs()
  ok('a permission prompt / picker we opened is not "leaving the app"; it expires on its own')

  // The app lock: 'immediately' re-locks after a real background, never after a background we skipped.
  assert.ok(lockOnResume('immediately', t0, t0 + 10))
  assert.ok(!lockOnResume('immediately', null, t0 + 10))
  ok('the fingerprint lock still asks after really leaving the app')

  // ---- 30–37 / 53: every message kind has actions; delete rules are the same for media
  assert.ok(hasActions({ body: { kind: undefined } }))
  assert.ok(!hasActions({ deleted: true, body: {} }))
  assert.ok(!hasActions({ body: { kind: 'system' } }))
  const now = Date.parse('2026-11-09T12:00:00Z')
  const photo = { fromMe: true, sentAt: '2026-11-09T10:00:00Z' }
  assert.ok(canDeleteForEveryone(photo, now))
  assert.ok(!canDeleteForEveryone({ ...photo, fromMe: false }, now))
  assert.ok(!canDeleteForEveryone({ ...photo, sentAt: '2026-11-07T10:00:00Z' }, now))
  assert.ok(!canDeleteForEveryone({ ...photo, deleted: true }, now))
  assert.ok(!canDeleteForEveryone({ ...photo, sentAt: 'nonsense' }, now))
  ok('photos/GIFs/videos: Delete for everyone for your own within 48 h, Delete for me always')

  // ---- strings: every language has every key, placeholders kept (read as text: the module needs the app's prefs store)
  const src = readFileSync(new URL('../src/core/i18n/extra/qa1109Chat.ts', import.meta.url), 'utf8')
  const lines = [...src.matchAll(/^\s+'(qchat\.[\w.]+)': '(.*)',$/gm)]
  const keys = [...new Set(lines.map((m) => m[1]))]
  assert.ok(keys.length >= 8)
  for (const k of keys) {
    const vals = lines.filter((m) => m[1] === k).map((m) => m[2])
    assert.strictEqual(vals.length, 4, k)
    assert.ok(vals.every((v) => v.trim().length > 0))
    if (vals[0].includes('{name}')) assert.ok(vals.every((v) => v.includes('{name}')), k)
  }
  ok('English, Telugu, Tamil and Hindi have every chat string, with {name} kept')

  console.log(`qa1109-chat: ${n} passed`)
}

main().catch((e) => { console.error(e); process.exit(1) })

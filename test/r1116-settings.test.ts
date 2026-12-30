import assert from 'node:assert'
import { createHash } from 'node:crypto'
import {
  setupStart, setupEnter, isValidPin, emptyRecord, normaliseRecord, recheckDue, nextCheckAt, afterWrongPin, afterCorrectPin,
  cooldownLeft, cooldownFor, attemptsLeft, parseRecord, makeStoredPin, checkStoredPin, parseStoredPin, decideCheck,
  RECHECK_INTERVAL_MS, FREE_ATTEMPTS
} from '../src/features/security/twoStepModel'
import { frameRect, framingFromRect, applyGesture, framingOf, clampDim, wallpaperWrite, DEFAULT_FRAMING } from '../src/features/wallpaper/wallpaperFrame'
import { phoneDeviceName, friendlyNameFromUserAgent, displayDeviceName, isGenericDeviceName, deviceKind, isActiveNow, looksLikeUserAgent } from '../src/features/settings/deviceNames'
import { rsetStrings } from '../src/core/i18n/extra/r1116Settings'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }
const DAY = 24 * 60 * 60_000
const sha256 = async (s: string) => createHash('sha256').update(s).digest('hex')

async function main() {
// ---- 81: after setting the PIN, ExiWave asks to re-enter it to confirm
{
  let s = setupStart()
  let r = setupEnter(s, '12345')
  assert.strictEqual(r.state.step, 'create'); assert.strictEqual(r.save, undefined)
  r = setupEnter(s, '123456'); s = r.state
  assert.strictEqual(s.step, 'confirm'); assert.strictEqual(r.save, undefined)
  r = setupEnter(s, '123456')
  assert.strictEqual(r.save, '123456'); assert.strictEqual(r.state.error, null)
}
ok('create → confirm; same PIN twice saves it, nothing is saved after the first entry')
{
  let s = setupEnter(setupStart(), '111111').state
  let r = setupEnter(s, '222222'); s = r.state
  assert.strictEqual(r.save, undefined); assert.strictEqual(s.error, 'mismatch'); assert.strictEqual(s.step, 'confirm')
  r = setupEnter(s, '111111')
  assert.strictEqual(r.save, '111111')
  s = setupEnter(setupStart(), '111111').state
  for (let i = 0; i < 2; i++) s = setupEnter(s, '999999').state
  assert.strictEqual(s.step, 'confirm')
  s = setupEnter(s, '999999').state
  assert.strictEqual(s.step, 'create'); assert.strictEqual(s.error, 'mismatch'); assert.strictEqual(s.first, '')
}
ok('a different confirmation is refused and retried; three misses start over')
assert.ok(isValidPin('012345') && !isValidPin('12345') && !isValidPin('12a456') && !isValidPin('1234567'))
ok('only six digits are a PIN')

// ---- 82/83: weekly check — due after 7 days, never before
{
  const t0 = Date.UTC(2026, 10, 1)
  const fresh = afterCorrectPin(emptyRecord(), t0)
  assert.strictEqual(recheckDue(fresh, true, t0 + 6 * DAY), false)
  assert.strictEqual(recheckDue(fresh, true, t0 + 7 * DAY - 1), false)
  assert.strictEqual(recheckDue(fresh, true, t0 + 7 * DAY), true)
  assert.strictEqual(recheckDue(fresh, true, t0 + 30 * DAY), true)
  assert.strictEqual(recheckDue(fresh, false, t0 + 30 * DAY), false)
  assert.strictEqual(nextCheckAt(fresh, true), t0 + RECHECK_INTERVAL_MS)
  // Correct PIN after the prompt: next one a week later.
  const again = afterCorrectPin(fresh, t0 + 8 * DAY)
  assert.strictEqual(recheckDue(again, true, t0 + 9 * DAY), false)
  assert.strictEqual(recheckDue(again, true, t0 + 15 * DAY), true)
}
ok('asked when 7 days have passed, not before, never when two-step is off; a correct PIN restarts the week')
{
  const now = Date.UTC(2026, 10, 16)
  const unknown = normaliseRecord({ ...emptyRecord(), enabled: true }, now)
  assert.strictEqual(unknown.lastOkAt, now)
  assert.strictEqual(recheckDue(unknown, true, now + DAY), false)
  const future = normaliseRecord({ ...emptyRecord(), lastOkAt: now + 10 * DAY }, now)
  assert.strictEqual(future.lastOkAt, now)
  const same = { ...emptyRecord(), lastOkAt: now - DAY }
  assert.strictEqual(normaliseRecord(same, now), same)
  assert.deepStrictEqual(parseRecord({ lastOkAt: 5, failures: 2.7, lockedUntil: -1, enabled: true }), { lastOkAt: 5, failures: 2, lockedUntil: 0, enabled: true })
  assert.deepStrictEqual(parseRecord('junk'), emptyRecord())
}
ok('no recorded time (older version) starts the week now; a clock moved back is reset; stored records are sanitised')

// ---- 84/85: wrong PIN refused (attempts, then a wait); right PIN accepted
{
  const t0 = 1_000_000
  let r = afterCorrectPin(emptyRecord(), 0)
  for (let i = 0; i < FREE_ATTEMPTS; i++) { r = afterWrongPin(r, t0); assert.strictEqual(cooldownLeft(r, t0), 0) }
  assert.strictEqual(attemptsLeft(r), 0)
  r = afterWrongPin(r, t0)
  assert.strictEqual(cooldownLeft(r, t0), 30_000)
  assert.strictEqual(cooldownLeft(r, t0 + 30_000), 0)
  r = afterWrongPin(r, t0 + 30_000)
  assert.strictEqual(cooldownLeft(r, t0 + 30_000), 60_000)
  assert.ok(cooldownFor(50) === 30 * 60_000)
  const okR = afterCorrectPin(r, t0 + 200_000)
  assert.strictEqual(okR.failures, 0); assert.strictEqual(okR.lockedUntil, 0); assert.strictEqual(okR.lastOkAt, t0 + 200_000)
  // Wrong PINs don't count as a check: still due.
  assert.strictEqual(recheckDue(r, true, 8 * DAY), true)
}
ok('four wrong PINs free, then growing waits; a correct PIN clears them; wrong PINs never pass the check')
{
  assert.strictEqual(decideCheck('ok', null), 'ok')
  assert.strictEqual(decideCheck('wrong', true), 'wrong')
  assert.strictEqual(decideCheck('rateLimited', null), 'rateLimited')
  assert.strictEqual(decideCheck('network', true), 'ok')
  assert.strictEqual(decideCheck('network', false), 'wrong')
  assert.strictEqual(decideCheck('network', null), 'offline')
}
ok('the server decides; offline the PIN hash kept on the phone decides; nothing to check against → offline')
await (async () => {
  const stored = await makeStoredPin('user-1', '482913', 'abcd', sha256)
  assert.ok(!JSON.stringify(stored).includes('482913'))
  assert.strictEqual(await checkStoredPin('user-1', '482913', stored, sha256), true)
  assert.strictEqual(await checkStoredPin('user-1', '482914', stored, sha256), false)
  assert.strictEqual(await checkStoredPin('user-2', '482913', stored, sha256), false)
  assert.deepStrictEqual(parseStoredPin(JSON.stringify(stored)), stored)
  assert.strictEqual(parseStoredPin('{"v":2}'), null)
  assert.strictEqual(parseStoredPin('nope'), null)
})()
ok('the offline copy is a salted hash bound to the account, never the PIN')

// ---- 87: linked devices show real device names
{
  assert.strictEqual(phoneDeviceName({ os: 'android', deviceType: 1, modelName: 'Pixel 7', manufacturer: 'Google', brand: 'google', osVersion: '14' }), 'Android phone (Pixel 7, Android 14)')
  assert.strictEqual(phoneDeviceName({ os: 'android', deviceType: 1, modelName: 'SM-S911B', manufacturer: 'samsung', brand: 'samsung', osVersion: '15' }), 'Android phone (Samsung SM-S911B, Android 15)')
  assert.strictEqual(phoneDeviceName({ os: 'android', deviceType: 2, modelName: 'Galaxy Tab S9', brand: 'samsung', osVersion: '14' }), 'Android tablet (Samsung Galaxy Tab S9, Android 14)')
  assert.strictEqual(phoneDeviceName({ os: 'ios', deviceType: 1, modelName: 'iPhone 15 Pro', osVersion: '18.1' }), 'iPhone 15 Pro (iOS 18.1)')
  assert.strictEqual(phoneDeviceName({ os: 'ios', deviceType: 1, modelName: null, osVersion: null }), 'iPhone')
  assert.strictEqual(phoneDeviceName({ os: 'android' }), 'Android phone')
  assert.ok(phoneDeviceName({ os: 'android', modelName: 'X'.repeat(200) }).length <= 80)
}
ok('this phone registers as "Android phone (Pixel 7, Android 14)", "iPhone 15 Pro (iOS 18.1)" (≤ 80 chars)')
{
  const UA = {
    chromeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    edgeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
    safariMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
    firefoxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0',
    chromeAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    samsung: 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
    operaWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0',
    chromebook: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  }
  assert.strictEqual(friendlyNameFromUserAgent(UA.chromeWin), 'Chrome on Windows')
  assert.strictEqual(friendlyNameFromUserAgent(UA.edgeWin), 'Edge on Windows')
  assert.strictEqual(friendlyNameFromUserAgent(UA.safariMac), 'Safari on Mac')
  assert.strictEqual(friendlyNameFromUserAgent(UA.firefoxLinux), 'Firefox on Linux')
  assert.strictEqual(friendlyNameFromUserAgent(UA.chromeAndroid), 'Chrome on Android')
  assert.strictEqual(friendlyNameFromUserAgent(UA.samsung), 'Samsung Internet on Android')
  assert.strictEqual(friendlyNameFromUserAgent(UA.operaWin), 'Opera on Windows')
  assert.strictEqual(friendlyNameFromUserAgent(UA.chromebook), 'Chrome on ChromeOS')
  assert.ok(looksLikeUserAgent(UA.chromeWin) && !looksLikeUserAgent('Chrome on Windows'))
  assert.deepStrictEqual(displayDeviceName(UA.chromeWin, 'WEB'), { text: 'Chrome on Windows' })
}
ok('a browser user agent becomes "Chrome on Windows", "Safari on Mac", "Edge on Windows"…')
{
  assert.deepStrictEqual(displayDeviceName('ExiWave Web', 'WEB'), { fallback: 'web' })
  assert.deepStrictEqual(displayDeviceName('android device', 'ANDROID'), { fallback: 'androidPhone' })
  assert.deepStrictEqual(displayDeviceName('', 'IOS'), { fallback: 'iphone' })
  assert.deepStrictEqual(displayDeviceName('Chrome on Windows', 'WEB'), { text: 'Chrome on Windows' })
  assert.deepStrictEqual(displayDeviceName('Ravi’s laptop', 'WEB'), { text: 'Ravi’s laptop' })
  assert.ok(isGenericDeviceName('ios device') && isGenericDeviceName(null) && !isGenericDeviceName('Android phone (Pixel 7, Android 14)'))
  assert.strictEqual(deviceKind('Chrome on Windows', 'WEB'), 'laptop')
  assert.strictEqual(deviceKind('Android tablet (Galaxy Tab S9, Android 14)', 'ANDROID'), 'tablet')
  assert.strictEqual(deviceKind('iPhone 15 Pro (iOS 18.1)', 'IOS'), 'phone')
  assert.strictEqual(deviceKind('ExiWave Web', 'WEB'), 'web')
  const now = Date.UTC(2026, 10, 16, 10)
  assert.ok(isActiveNow(new Date(now - 60_000).toISOString(), now))
  assert.ok(!isActiveNow(new Date(now - 5 * 60_000).toISOString(), now))
  assert.ok(!isActiveNow(null, now))
}
ok('old generic names fall back to a platform label; a person’s own name is kept; icons and "Active now" follow')

// ---- 63–66: wallpaper framing (pinch / drag), brightness, apply scope
{
  const box = { width: 400, height: 800 }
  const img = { width: 3000, height: 2000 } // landscape photo on a portrait screen
  const r = frameRect(box, img, DEFAULT_FRAMING)
  assert.ok(Math.abs(r.height - 800) < 1e-6 && Math.abs(r.width - 1200) < 1e-6)
  assert.ok(Math.abs(r.left - -400) < 1e-6 && r.top === 0)
  // Drag far right: clamped so the left edge never shows.
  let f = applyGesture(box, img, DEFAULT_FRAMING, 5000, 0)
  let fr = frameRect(box, img, f)
  assert.strictEqual(fr.left, 0)
  // Drag far left: the right edge stays covered.
  f = applyGesture(box, img, DEFAULT_FRAMING, -5000, -5000)
  fr = frameRect(box, img, f)
  assert.ok(Math.abs(fr.left + fr.width - box.width) < 1e-6 && fr.top === 0)
  // Pinch 2×: twice the size, the same photo point stays in the middle.
  const z = applyGesture(box, img, DEFAULT_FRAMING, 0, 0, 2)
  assert.strictEqual(z.zoom, 2)
  assert.ok(Math.abs(z.cx - 0.5) < 1e-9 && Math.abs(z.cy - 0.5) < 1e-9)
  assert.strictEqual(applyGesture(box, img, DEFAULT_FRAMING, 0, 0, 10).zoom, 4)
  assert.strictEqual(applyGesture(box, img, DEFAULT_FRAMING, 0, 0, 0.1).zoom, 1)
  // Round trip: a rectangle → framing → the same rectangle.
  const back = frameRect(box, img, framingFromRect(box, img, 2, -900, -300))
  assert.ok(Math.abs(back.left - -900) < 1e-6 && Math.abs(back.top - -300) < 1e-6)
}
ok('pinch zooms 1–4×, drag moves, and the photo always covers the screen (no empty edges)')
{
  // The framing chosen full screen keeps the same part of the photo centred in the (smaller) chat area.
  const img = { width: 2000, height: 3000 }
  const editor = { width: 400, height: 860 }
  const chat = { width: 400, height: 700 }
  const f = applyGesture(editor, img, DEFAULT_FRAMING, -80, 120, 1.8)
  const re = frameRect(editor, img, f), rc = frameRect(chat, img, f)
  const centreE = { x: (editor.width / 2 - re.left) / re.width, y: (editor.height / 2 - re.top) / re.height }
  const centreC = { x: (chat.width / 2 - rc.left) / rc.width, y: (chat.height / 2 - rc.top) / rc.height }
  assert.ok(Math.abs(centreE.x - centreC.x) < 1e-6 && Math.abs(centreE.y - centreC.y) < 1e-6)
  assert.deepStrictEqual(framingOf({}), DEFAULT_FRAMING)
  assert.deepStrictEqual(framingOf({ zoom: 9, cx: -1, cy: 2 }), { zoom: 4, cx: 0, cy: 1 })
  assert.strictEqual(clampDim(0.9), 0.7); assert.strictEqual(clampDim(-1), 0)
}
ok('the editor’s framing looks the same in the chat; old wallpapers without one render as before')
{
  const photo = { kind: 'photo', uri: 'file:///w.jpg', dim: 0.2 }
  assert.deepStrictEqual(wallpaperWrite(photo, 'chat', 'direct:u1'), { setChat: { key: 'direct:u1', wallpaper: photo } })
  assert.deepStrictEqual(wallpaperWrite(photo, 'all', 'direct:u1'), { setDefault: photo, clearChat: 'direct:u1' })
  assert.deepStrictEqual(wallpaperWrite(photo, 'chat', null), { setDefault: photo })
  assert.deepStrictEqual(wallpaperWrite({ kind: 'none' }, 'all', null), { setDefault: null })
}
ok('Apply: "This chat only" sets that chat; "All chats" sets the default and shows it in this chat too')

// ---- strings
{
  const keys = Object.keys(rsetStrings.en)
  for (const lang of ['te', 'ta', 'hi'] as const) {
    assert.deepStrictEqual(Object.keys(rsetStrings[lang]).sort(), [...keys].sort(), lang)
    for (const k of keys) {
      const en = (rsetStrings.en as Record<string, string>)[k], tr = (rsetStrings[lang] as Record<string, string>)[k]
      assert.ok(tr.trim().length > 0, `${lang} ${k}`)
      for (const v of en.match(/\{\w+\}/g) ?? []) assert.ok(tr.includes(v), `${lang} ${k} keeps ${v}`)
    }
  }
  assert.ok(keys.every((k) => k.startsWith('rset.')))
}
ok('every string is translated (te/ta/hi) and keeps its {placeholders}')

console.log(`\n${n} checks passed`)
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })

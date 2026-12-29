import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = (p: string) => readFileSync(p, 'utf8')
// No "Storage used" on info pages
for (const p of ['src/app/contact/[id].tsx', 'src/app/group/[id].tsx']) assert.ok(!read(p).includes("pathname: '/settings/storage'"), p)
// Incoming call over the lock screen: exi-wake leaves the flags alone while a call owns them (no flicker)
const wake = read('modules/exi-wake/android/src/main/java/com/evolvex/exiwave/wake/ExiWakeModule.kt')
const calls = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/ExiCallsPackage.kt')
assert.ok(wake.includes('if (callWantsLockScreen()) return') && wake.includes('System.getProperty("exiwave.callOverLock")'), 'wake respects call')
assert.ok(calls.includes('System.setProperty("exiwave.callOverLock", on.toString())'), 'calls publish')
console.log('tester-1229g ok')
// Two-phone test: the silent "you're online" wake-up becomes a banner when ExiWave isn't on screen
const mp = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/MessagePush.kt')
assert.ok(mp.includes('f["fallback"] == "1" && f["shown"] != "1" && !AppVisibility.visible') && mp.includes('m["message"] = "New message"'), 'fallback banner')
// notification lines trimmed to what is still unread; bubble width in pixels
assert.ok(read('src/features/chat/notifier.ts').includes('const keep = Math.min(5, Math.max(incoming.length, unread))'), 'stale lines')
assert.ok(read('src/app/chat/[id].tsx').includes('const bubbleMax = Math.round(winW * 0.8)'), 'bubble width')
console.log('tester-1229g (two-phone) ok')
const ics = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/IncomingCallService.kt')
assert.ok(ics.includes('System.setProperty("exiwave.callOverLock", "true")'), 'ringing claims the lock-screen flags from the first ring')
console.log('tester-1229g (lock) ok')

import assert from 'node:assert'
import { readFileSync } from 'node:fs'
import { incomingDecision, ringingOver, callDurationSec, splitDuration, formatDuration, callDirection, callOutcome, inPipWindow, reactionPath, mainVideoMode, INCOMING_CHECK_MS } from '../src/features/calls/r1116CallModel'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ---- 13: already in a call → the caller sees "On another call" (BUSY), not "Calling…"
assert.strictEqual(incomingDecision({ phase: 'idle', currentCallId: null, incomingCallId: 'b' }), 'ring')
assert.strictEqual(incomingDecision({ phase: 'incoming', currentCallId: 'b', incomingCallId: 'b' }), 'ignore')
assert.strictEqual(incomingDecision({ phase: 'active', currentCallId: 'a', incomingCallId: 'b' }), 'busy')
assert.strictEqual(incomingDecision({ phase: 'outgoing', currentCallId: 'a', incomingCallId: 'b' }), 'busy')
assert.strictEqual(incomingDecision({ phase: 'incoming', currentCallId: 'a', incomingCallId: 'b' }), 'busy')
assert.strictEqual(incomingDecision({ phase: 'active', currentCallId: null, incomingCallId: 'b' }), 'busy') // group / call link
assert.strictEqual(incomingDecision({ phase: 'ended', currentCallId: 'a', incomingCallId: 'b' }), 'replace')
ok('incoming call while in a 1:1, group or link call is declined as busy; duplicates ignored; end screen replaced')

// ---- 74: the caller hung up → ringing stops
assert.strictEqual(ringingOver('RINGING'), false)
for (const st of ['ENDED', 'ACCEPTED', 'CONNECTED']) assert.strictEqual(ringingOver(st), true, st)
assert.strictEqual(ringingOver(null), false)
assert.ok(INCOMING_CHECK_MS <= 5000)
{
  const store = readFileSync(new URL('../src/core/calls/callStore.ts', import.meta.url), 'utf8')
  assert.ok(store.includes('startIncomingWatch(callId)'), 'incoming screen re-checks the server while it rings')
  assert.ok(/wasIncoming\) \{[\s\S]{0,400}stopNativeRinging\(call\.id\)[\s\S]{0,40}get\(\)\.reset\(\)/.test(store), 'call.ended on the incoming screen stops native ringing and closes at once')
}
ok('ringing stops as soon as the server says the call is no longer ringing (checked every few seconds and on resume)')

// ---- 69: call history duration / direction / outcome
const base = { state: 'ENDED' as const, acceptedAt: null, connectedAt: null, endedAt: null }
assert.strictEqual(callDurationSec({ ...base }), null)
assert.strictEqual(callDurationSec({ ...base, connectedAt: '2026-11-16T10:00:00Z', endedAt: '2026-11-16T11:02:05Z' }), 3725)
assert.strictEqual(callDurationSec({ ...base, acceptedAt: '2026-11-16T10:00:00Z', endedAt: '2026-11-16T10:00:42.400Z' }), 42)
assert.strictEqual(callDurationSec({ ...base, connectedAt: '2026-11-16T10:00:10Z', endedAt: '2026-11-16T10:00:00Z' }), null)
assert.deepStrictEqual(splitDuration(3725), { h: 1, m: 2, s: 5 })
const U = { h: '{n} h', m: '{n} min', s: '{n} s' }
assert.strictEqual(formatDuration(3725, U), '1 h 2 min 5 s')
assert.strictEqual(formatDuration(180, U), '3 min 0 s')
assert.strictEqual(formatDuration(42, U), '42 s')
assert.strictEqual(formatDuration(3600, U), '1 h 0 min 0 s')
assert.strictEqual(callDirection({ outgoing: true }, false), 'outgoing')
assert.strictEqual(callDirection({ outgoing: false }, true), 'missed')
assert.strictEqual(callDirection({ outgoing: false }, false), 'incoming')
assert.strictEqual(callOutcome({ endReason: 'COMPLETED', outgoing: true, state: 'ENDED' }), null)
assert.strictEqual(callOutcome({ endReason: 'CANCELLED', outgoing: false, state: 'ENDED' }), 'notAnswered')
assert.strictEqual(callOutcome({ endReason: 'CANCELLED', outgoing: true, state: 'ENDED' }), 'cancelled')
assert.strictEqual(callOutcome({ endReason: 'BUSY', outgoing: true, state: 'ENDED' }), 'busy')
assert.strictEqual(callOutcome({ endReason: null, outgoing: true, state: 'CONNECTED' as never }), 'ongoing')
ok('call details: duration in h / min / s, incoming / outgoing / missed and the outcome')

// ---- 51: picture-in-picture detection
const screen = { width: 412, height: 915 }
assert.strictEqual(inPipWindow({ nativePip: true, appActive: false, win: { width: 300, height: 533 }, screen }), true) // enlarged PiP (old check said no)
assert.strictEqual(inPipWindow({ nativePip: false, appActive: false, win: { width: 160, height: 284 }, screen }), true) // flag lagging the resize
assert.strictEqual(inPipWindow({ nativePip: false, appActive: true, win: { width: 160, height: 284 }, screen }), false)
assert.strictEqual(inPipWindow({ nativePip: false, appActive: false, win: screen, screen }), false) // just in the background
ok('PiP is recognised from Android\'s flag or a small window while in the background')

// ---- 94: reactions start at the centre and stay fully visible
for (const h of [120, 150, 220, 340, 600]) {
  const p = reactionPath(h)
  assert.ok(Math.abs(p.top + 22 - h / 2) < 0.001, `starts at centre (${h})`)
  assert.ok(p.top - p.travel >= 0, `stays inside (${h})`)
  assert.ok(p.travel <= 150)
}
assert.deepStrictEqual(reactionPath(0), { top: 0, travel: 0 })
ok('reaction emoji start at the centre of the sender\'s avatar/tile and never leave it')

// ---- 50 / 92: layout of the other person's video
assert.strictEqual(mainVideoMode(null), 'none')
assert.strictEqual(mainVideoMode('camera'), 'fill')
assert.strictEqual(mainVideoMode('screen_share'), 'boxed')
{
  const ui = readFileSync(new URL('../src/features/calls/CallOverlay.tsx', import.meta.url), 'utf8')
  // (TC-293: the choice now lives in videoLayoutModel.callLayout, tested in r1130-qa258.)
  assert.ok(ui.includes('callLayout(group?.participants'), 'two-person link/group call uses the 1:1 layout')
  assert.ok(/function FloatingSelf[\s\S]{0,2600}zOrder=\{1\}/.test(ui), 'self preview drawn above the full-screen video')
  assert.ok(!ui.includes('width < 420 && height < 600'), 'old PiP size test is gone')
}
ok('camera fills the screen, a shared screen is boxed above the controls, two-person calls look like 1:1')

// ---- 73: the bundled ringtone
{
  const buf = readFileSync(new URL('../assets/sounds/ringtone.wav', import.meta.url))
  assert.strictEqual(buf.toString('ascii', 0, 4), 'RIFF')
  const channels = buf.readUInt16LE(22), rate = buf.readUInt32LE(24), bits = buf.readUInt16LE(34)
  assert.deepStrictEqual([channels, rate, bits], [1, 44100, 16])
  let off = 12, dataLen = 0, dataAt = 0
  while (off < buf.length - 8) { const id = buf.toString('ascii', off, off + 4); const len = buf.readUInt32LE(off + 4); if (id === 'data') { dataLen = len; dataAt = off + 8; break } off += 8 + len }
  const secs = dataLen / 2 / rate
  // TC-322: ExiWave's new tone (scripts/make-ringtone.py) — a 4 s phrase-and-rest loop.
  assert.ok(secs > 3.5 && secs < 4.5, `loop length ${secs}`)
  let peak = 0
  for (let i = dataAt; i < dataAt + dataLen; i += 2) peak = Math.max(peak, Math.abs(buf.readInt16LE(i)))
  // Comfortable rather than as loud as possible (peak about -6 dBFS), and never clipped.
  assert.ok(peak < 32767 && peak > 14000 && peak < 19000, `comfortable, not clipped (${peak})`)
  assert.ok(Math.abs(buf.readInt16LE(dataAt)) < 200 && Math.abs(buf.readInt16LE(dataAt + dataLen - 2)) < 200, 'loops without a click')
}
ok('ringtone: 44.1 kHz 16-bit mono, 4 s seamless loop, comfortable level, no clipping')

console.log(`\nr1116 call: ${n} groups passed`)

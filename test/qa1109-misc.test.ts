import assert from 'node:assert'
import { ListenSession, mergeHeard, LISTEN_TIMING } from '../src/features/exi/listenSession'
import { shownRoll } from '../src/features/games/ludo/lastRoll'
import { nextFlash, recordingLabel, recordingProgress } from '../src/features/camera/cameraModel'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// (TC-301: Wave and shake-to-Wave were removed; their tests went with them.)

// ---- 45: Hey Exi keeps listening through pauses and never throws heard words away
const T = LISTEN_TIMING
{
  const s = new ListenSession(0)
  s.started()
  assert.deepStrictEqual(s.result('hey sexy', true, 0.9, 500), { kind: 'none' })
  // A 2.5 s pause after "Hey Exi" doesn't end the turn …
  assert.deepStrictEqual(s.tick(3000), { kind: 'none' })
  assert.deepStrictEqual(s.result('call', false, 0, 3200), { kind: 'none' })
  assert.deepStrictEqual(s.result('call mom', true, 0.8, 3600), { kind: 'none' })
  assert.deepStrictEqual(s.tick(3600 + 1000), { kind: 'none' })   // a short pause mid-request is fine
  assert.deepStrictEqual(s.tick(3600 + T.silenceMs), { kind: 'stop' })
  assert.deepStrictEqual(s.end(3600 + T.silenceMs + 200), { kind: 'deliver', text: 'hey sexy call mom', confidence: 0.8 })
}
ok('a pause after "Hey Exi" keeps listening; the request is answered after you stop')
{
  const s = new ListenSession(0); s.started()
  s.result('set an alarm', false, 0, 800)
  // Google often says no-speech / no-match although partial words came in: use them.
  assert.deepStrictEqual(s.error('no-speech', 1900), { kind: 'deliver', text: 'set an alarm', confidence: -1 })
}
ok('a "no-speech" after partial words delivers those words instead of "didn\'t catch that"')
{
  const s = new ListenSession(0); s.started()
  assert.deepStrictEqual(s.error('no-speech', 400), { kind: 'restart' })
  // TC-254: a quiet stop inside the turn's 8 s first-word window restarts silently too …
  const again = new ListenSession(1000, 1, T, 0); again.started()
  assert.deepStrictEqual(again.error('no-speech', 1400), { kind: 'restart' })
  // … and once the window is used up it is "didn't catch that".
  const late = new ListenSession(6000, 2, T, 0); late.started()
  assert.deepStrictEqual(late.error('no-speech', T.firstWordMs + 100), { kind: 'didntCatch' })
  const busy = new ListenSession(0); assert.deepStrictEqual(busy.error('audio-capture', 300), { kind: 'restart' })
  const busyAgain = new ListenSession(400, 1, T, 0); busyAgain.started()
  assert.deepStrictEqual(busyAgain.error('audio-capture', 600), { kind: 'fail', error: 'audio-capture' })
}
ok('a spurious or quiet engine stop restarts silently within the 8 s first-word window; then "didn\'t catch that"')
{
  const s = new ListenSession(0)
  assert.deepStrictEqual(s.end(200), { kind: 'none' })            // stale 'end' of the previous run
  assert.deepStrictEqual(s.error('aborted', 250), { kind: 'none' }) // the previous run being cancelled
  assert.strictEqual(s.isDone(), false)
}
ok('late events from the previous recogniser run do not end the new turn')
{
  const s = new ListenSession(0); s.started()
  assert.deepStrictEqual(s.tick(T.firstWordMs - 100), { kind: 'none' })
  assert.deepStrictEqual(s.tick(T.firstWordMs), { kind: 'stop' })
  assert.deepStrictEqual(s.tick(T.firstWordMs + T.stopGraceMs), { kind: 'didntCatch' })
}
ok('silence: waits 8 s for the first word, and finishes even if the engine never sends "end"')
{
  const s = new ListenSession(0); s.started()
  s.result('what is the weather', false, 0, 1000)
  s.requestStop(1500)
  assert.deepStrictEqual(s.result('what is the weather today', true, 0.7, 1700), { kind: 'deliver', text: 'what is the weather today', confidence: 0.7 })
  assert.deepStrictEqual(s.end(1800), { kind: 'none' })
}
ok('tapping the mic to finish uses the last words, and only once')
assert.strictEqual(mergeHeard('hey exi', 'hey exi call mom'), 'hey exi call mom')   // iOS: cumulative
assert.strictEqual(mergeHeard('hey exi', 'call mom'), 'hey exi call mom')           // Android: segments
assert.strictEqual(mergeHeard('call mom', 'mom'), 'call mom')
ok('continuous results are joined correctly on iOS and Android')

// ---- 49: every dice roll is visible, also before the first 6
{
  const view = { dice: null, turnSeat: 1, lastRoll: 3, rolls: 1, log: [{ t: 'roll', seat: 0, v: 3 }, { t: 'noMove', seat: 0, v: 3 }] }
  const r = shownRoll(view)
  assert.deepStrictEqual(r && { value: r.value, seat: r.seat, outcome: r.outcome }, { value: 3, seat: 0, outcome: 'noMove' })
  const moving = shownRoll({ dice: 6, turnSeat: 0, rolls: 2, log: [{ t: 'roll', seat: 0, v: 6 }] })
  assert.strictEqual(moving?.value, 6)
  // Same number twice in a row (other player) → different key → the die tumbles again.
  const a = shownRoll({ dice: null, turnSeat: 2, rolls: 5, log: [{ t: 'roll', seat: 0, v: 2 }, { t: 'noMove', seat: 0, v: 2 }] })
  const b = shownRoll({ dice: null, turnSeat: 3, rolls: 6, log: [{ t: 'roll', seat: 0, v: 2 }, { t: 'noMove', seat: 0, v: 2 }, { t: 'roll', seat: 1, v: 2 }, { t: 'noMove', seat: 1, v: 2 }] })
  assert.notStrictEqual(a?.key, b?.key); assert.strictEqual(b?.seat, 1)
  // Without the server counter: the key ignores later moves (no re-tumble when a token moves).
  const k1 = shownRoll({ dice: 4, turnSeat: 0, log: [{ t: 'roll', seat: 0, v: 4 }] })?.key
  const k2 = shownRoll({ dice: null, turnSeat: 1, log: [{ t: 'roll', seat: 0, v: 4 }, { t: 'move', seat: 0, v: 1 }] })?.key
  assert.strictEqual(k1, k2)
  assert.strictEqual(shownRoll({ dice: null, turnSeat: 0, log: [] }), null)
}
ok('dice show rolls with no legal move, whose roll it was, and re-roll on repeated numbers')

// ---- 61: in-app camera helpers
assert.strictEqual(nextFlash('off', 'image'), 'auto'); assert.strictEqual(nextFlash('auto', 'image'), 'on'); assert.strictEqual(nextFlash('on', 'image'), 'off')
assert.strictEqual(nextFlash('off', 'video'), 'on'); assert.strictEqual(nextFlash('on', 'video'), 'off')
assert.strictEqual(recordingLabel(7400, 30), '0:07 / 0:30'); assert.strictEqual(recordingLabel(45_000, 30), '0:30 / 0:30')
assert.strictEqual(recordingProgress(15_000, 30), 0.5)
ok('camera flash cycles and the 30 s recording counter')

console.log(`qa1109 misc: ${n} checks passed`)

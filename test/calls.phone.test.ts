import assert from 'node:assert'
import { blocksNewCall, incomingWhile, holdStep, holdBanner, parseHold, onPhoneCall } from '../src/features/calls/phoneCallModel'
import { conversationLines, upsertSegment, benignSpeechError, type Segment } from '../src/features/calls/captionPolicy'
import { BottomPin, SETTLE_MS } from '../src/features/chat/bottomPin'
import { callerNamesJson } from '../src/features/calls/callerNames'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ---- normal phone calls
assert.ok(blocksNewCall('offhook')); assert.ok(!blocksNewCall('idle')); assert.ok(!blocksNewCall('ringing')); assert.ok(!blocksNewCall(undefined))
ok('an ExiWave call cannot be started during a normal phone call')
assert.strictEqual(incomingWhile('offhook'), 'busy'); assert.strictEqual(incomingWhile('idle'), 'ring'); assert.strictEqual(incomingWhile('ringing'), 'ring')
ok('an ExiWave call during a phone call is answered "busy" (caller sees "On another call"), otherwise it rings')
let hold = false
const seen: boolean[] = []
for (const s of ['idle', 'offhook', 'offhook', 'idle', 'idle']) { const st = holdStep(hold, s); if (st.changed) seen.push(st.onHold); hold = st.onHold }
assert.deepStrictEqual(seen, [true, false])
ok('hold starts once when the phone call takes over and ends once when it is over')
assert.strictEqual(holdBanner(true, false), 'me'); assert.strictEqual(holdBanner(false, true), 'peer'); assert.strictEqual(holdBanner(true, true), 'me'); assert.strictEqual(holdBanner(false, false), null)
assert.strictEqual(parseHold({ t: 'hold', on: true }), true); assert.strictEqual(parseHold({ t: 'hold', on: false }), false)
assert.strictEqual(parseHold({ t: 'react', emoji: '👍' }), null); assert.strictEqual(parseHold({ t: 'hold', on: 'yes' }), null)
assert.ok(onPhoneCall('offhook') && !onPhoneCall('idle'))
ok('both phones show the hold: mine first, then "{name} is on another call"; other call messages are ignored')

// ---- captions show the whole conversation
const seg = (seq: number, at: number, text = 'x' + seq): Omit<Segment, 'translated' | 'trState'> => ({ seq, text, lang: 'en', final: true, at })
let peer: Segment[] = []; let mine: Segment[] = []
peer = upsertSegment(peer, seg(0, 100, 'hello'))
mine = upsertSegment(mine, seg(0, 200, 'hi there'))
peer = upsertSegment(peer, { ...seg(1, 300, 'how'), final: false })
peer = upsertSegment(peer, { ...seg(1, 900, 'how are you'), final: true }) // partial → final keeps its start time
const lines = conversationLines(peer, mine)
assert.deepStrictEqual(lines.map((l) => `${l.who}:${l.seg.text}`), ['peer:hello', 'me:hi there', 'peer:how are you'])
assert.strictEqual(new Set(lines.map((l) => l.key)).size, 3)
mine = upsertSegment(mine, seg(1, 1000, 'fine'))
assert.deepStrictEqual(conversationLines(peer, mine).map((l) => l.seg.text), ['hi there', 'how are you', 'fine'])
assert.deepStrictEqual(conversationLines([], []), [])
ok('captions show both people in the order they spoke, newest 3 lines, unique keys')
assert.ok(benignSpeechError('no-speech') && benignSpeechError('busy') && benignSpeechError('client'))
assert.ok(!benignSpeechError('audio-capture') && !benignSpeechError('not-allowed') && !benignSpeechError(undefined))
ok('a busy/idle speech recogniser is retried; real failures are counted and reported')

// ---- chat opens at the latest message
const t0 = 1_000_000
const pin = new BottomPin(t0)
pin.onScroll(900, t0 + 100) // the list jumped while still loading
assert.ok(pin.shouldStick(t0 + 200)); assert.ok(pin.settling(t0 + 200))
pin.onScroll(0, t0 + SETTLE_MS + 10)
assert.ok(pin.shouldStick(t0 + SETTLE_MS + 20))
pin.onScroll(400, t0 + SETTLE_MS + 30) // after settling, a position away from the end means they scrolled up: stay there
assert.ok(!pin.shouldStick(t0 + SETTLE_MS + 40))
pin.toEnd(); assert.ok(pin.shouldStick(t0 + SETTLE_MS + 50))
ok('opening a chat keeps it at the latest message while it loads (old GIFs no longer stop it halfway)')
const p2 = new BottomPin(t0)
p2.userDrag(); p2.onScroll(600, t0 + 10)
assert.ok(!p2.shouldStick(t0 + 20))
const p3 = new BottomPin(t0); p3.jumpedAway(); assert.ok(!p3.shouldStick(t0 + 1))
ok('scrolling up yourself, or jumping to a quoted message, is never pulled back down')

// ---- names on the call screen when the app is closed
assert.deepStrictEqual(JSON.parse(callerNamesJson([{ userId: 'a', alias: 'Amma', displayName: 'Lakshmi' }, { userId: 'b', displayName: ' Bala ' }, { userId: 'c' }, { alias: 'x' }, null])), { a: 'Amma', b: 'Bala' })
assert.strictEqual(callerNamesJson(undefined), '{}')
ok('closed-app call screen: your name for the caller first, then theirs; junk ignored')

console.log(`calls, captions & chat position: ${n} checks passed`)

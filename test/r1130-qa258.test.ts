import './setup'
import assert from 'node:assert'
import { parseTimerEvent, timerLineId, serverLacksTimers, disappearsAt, dmLineKey, lineDateTime, SERVER_TTLS, CHAT_TIMER } from '../src/features/chat/disappearModel'
import { shouldSweep } from '../src/features/chat/round8Model'
import { overlayTypers, typingUntil, TYPING_MAX_MS, typingLabel } from '../src/features/chat/typingLabel'
import { pickSenderName } from '../src/core/push/senderNameModel'
import { callerNamesJson, groupNamesJson } from '../src/features/calls/callerNames'
import { callLayout, cornerPos, nearestCorner, previewSize, isTap } from '../src/features/calls/videoLayoutModel'
import { chat1130Strings } from '../src/core/i18n/extra/chat1130'
import { rCallStrings } from '../src/core/i18n/extra/r1116Call'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ── TC-258: the server's timer event ─────────────────────────────────────────────────────────────
const at = '2026-11-30T11:00:00.123456Z'
const ev = parseTimerEvent(JSON.stringify({ eventId: 'e1', conversationType: 'DIRECT', peerId: 'B', by: 'A', ttlSeconds: 86400, previous: 0, at }))
assert.ok(ev && ev.peerId === 'B' && ev.by === 'A' && ev.ttlSeconds === 86400 && ev.previous === 0)
assert.strictEqual(CHAT_TIMER, 'chat-timer')
assert.strictEqual(parseTimerEvent('not json'), null, 'garbage ignored')
assert.strictEqual(parseTimerEvent(JSON.stringify({ conversationType: 'DIRECT', peerId: 'B', by: 'A', ttlSeconds: 3600, at })), null, 'only the server choices')
assert.strictEqual(parseTimerEvent(JSON.stringify({ conversationType: 'DIRECT', by: 'A', ttlSeconds: 86400, at })), null, 'direct needs the peer')
assert.strictEqual(parseTimerEvent(JSON.stringify({ conversationType: 'GROUP', by: 'A', ttlSeconds: 0, at })), null, 'group needs the group')
assert.ok(parseTimerEvent(JSON.stringify({ conversationType: 'GROUP', groupId: 'G', by: 'A', ttlSeconds: 0, previous: 86400, at })))
assert.strictEqual(parseTimerEvent(JSON.stringify({ conversationType: 'DIRECT', peerId: 'B', by: 'A', ttlSeconds: 86400, at: 'yesterday' })), null, 'needs a real time')
assert.deepStrictEqual([...SERVER_TTLS], [0, 86400, 604800, 2592000])
ok('TC-258 server timer events are parsed strictly (malformed → no line)')

// The phone that changed it (server answer) and every other phone (event) make the same line id → shown once.
assert.strictEqual(timerLineId('A', 86400, at), timerLineId('A', 86400, '2026-11-30T11:00:00.9Z'))
assert.notStrictEqual(timerLineId('A', 86400, at), timerLineId('A', 0, at))
assert.notStrictEqual(timerLineId('A', 86400, at), timerLineId('B', 86400, at))
ok('TC-258 one line per change on both phones')

assert.strictEqual(serverLacksTimers({ status: 404 }), true)
assert.strictEqual(serverLacksTimers({ status: 405 }), true)
assert.strictEqual(serverLacksTimers({ status: 403 }), false, 'a refusal is not a fallback')
assert.strictEqual(serverLacksTimers({ status: null }), false, 'offline is not a fallback (no line, no change)')
assert.strictEqual(serverLacksTimers(new Error('x')), false)
ok('TC-258 older-server fallback only on 404/405/501')

// Sweep: the server's stamp wins; "Keep in chat" still keeps.
const now = Date.parse('2026-12-01T12:00:00Z')
const sent = '2026-11-30T11:00:00Z'
assert.strictEqual(disappearsAt({ sentAt: sent, disappearAt: '2026-12-01T11:00:00Z', body: {} }), Date.parse('2026-12-01T11:00:00Z'))
assert.strictEqual(disappearsAt({ sentAt: sent, body: { ttlSeconds: 86400 } }), Date.parse(sent) + 86400_000)
assert.strictEqual(disappearsAt({ sentAt: sent, body: {} }), null)
assert.strictEqual(shouldSweep({ sentAt: sent, disappearAt: '2026-12-01T11:00:00Z', body: {} }, now), true)
assert.strictEqual(shouldSweep({ sentAt: sent, disappearAt: '2026-12-01T13:00:00Z', body: { ttlSeconds: 60 } }, now), false, 'server stamp wins over the phone count')
assert.strictEqual(shouldSweep({ sentAt: sent, disappearAt: '2026-12-01T11:00:00Z', kept: true, body: {} }, now), false)
assert.strictEqual(shouldSweep({ sentAt: sent, body: { ttlSeconds: 86400 } }, now), true, 'old messages without a stamp still sweep')
assert.strictEqual(shouldSweep({ sentAt: sent, body: {} }, now), false)
ok('TC-258 sweep uses disappearAt, keeps "Keep in chat"')

assert.strictEqual(dmLineKey(0, 86400, true), 'c30.dm.youOn')
assert.strictEqual(dmLineKey(0, 86400, false), 'c30.dm.nameOn')
assert.strictEqual(dmLineKey(86400, 0, false), 'c30.dm.nameOff')
assert.strictEqual(dmLineKey(86400, 604800, true), 'c30.dm.youChanged')
const dt = lineDateTime('2026-11-30T11:00:00Z', 'en-IN')
assert.ok(dt && /30/.test(dt.date) && /November/.test(dt.date) && /2026/.test(dt.date), JSON.stringify(dt))
assert.ok(dt && /\d{1,2}:\d{2}/.test(dt.time), JSON.stringify(dt))
assert.strictEqual(lineDateTime('nope', 'en-IN'), null)
const line = chat1130Strings.en['c30.dm.nameOn'].replace('{name}', 'Bala').replace('{date}', '30 November 2026').replace('{time}', '4:30 PM')
assert.strictEqual(line, 'Disappearing messages were turned on by Bala on 30 November 2026 at 4:30 PM.')
ok('TC-258 line text names the person, date and time')

// ── TC-260: typing overlay ───────────────────────────────────────────────────────────────────────
const t0 = 1_000_000
const E = { me: { kind: 'typing' as const, until: t0 + 5000 }, b: { kind: 'typing' as const, until: t0 + 5000 }, c: { kind: 'recording' as const, until: t0 - 1 } }
const o = overlayTypers(E, 'me', t0)
assert.ok(o && Object.keys(o.entries).join() === 'b' && o.kind === 'typing', 'own phone and expired entries are left out')
assert.strictEqual(overlayTypers({ me: E.me }, 'me', t0), null)
assert.strictEqual(overlayTypers({ b: { kind: 'recording', until: t0 + 1 } }, 'me', t0)?.kind, 'recording')
assert.strictEqual(overlayTypers(E, 'me', t0 + 6000), null, 'timeout without a STOP')
assert.strictEqual(typingUntil(600_000, t0), t0 + TYPING_MAX_MS, 'a frame cannot keep it on forever')
assert.strictEqual(typingUntil(undefined, t0), t0 + 6000)
assert.strictEqual(typingUntil(10, t0), t0 + 1000)
const W = { isTyping: 'is typing…', areTyping: 'are typing…', peopleTyping: 'people are typing…', isRecording: 'is recording a voice message…', and: 'and' }
assert.strictEqual(typingLabel(o!.entries, () => 'Bala Krishna', t0, W), 'Bala is typing…')
ok('TC-260 overlay: others only, expiry, label')

// ── TC-287: names ───────────────────────────────────────────────────────────────────────────────
assert.strictEqual(pickSenderName({ phonebook: 'Bala (saved)', profile: 'Bala K', phone: '+91 98' }, 'x'), 'Bala (saved)')
assert.strictEqual(pickSenderName({ profile: 'Bala K', phone: '+91 98' }, 'x'), 'Bala K', 'unsaved → ExiWave name, not the number')
assert.strictEqual(pickSenderName({ phone: '+91 98' }, 'x'), '+91 98', 'number as the last resort')
assert.strictEqual(pickSenderName({ alias: 'Anna', phonebook: 'Bala' }, 'x'), 'Anna')
assert.strictEqual(pickSenderName({}, 'Someone'), 'Someone')
assert.deepStrictEqual(JSON.parse(callerNamesJson([{ userId: 'u1', displayName: 'Own' }, { userId: 'u2', alias: 'Alias', displayName: 'Own2' }, { userId: 'u3', displayName: 'Own3' }], { u1: 'Phonebook1', u3: 'Phonebook3' })),
  { u1: 'Phonebook1', u2: 'Alias', u3: 'Phonebook3' })
assert.deepStrictEqual(JSON.parse(groupNamesJson({ g1: { name: ' Family ' }, g2: { name: '' }, g3: undefined })), { g1: 'Family' })
ok('TC-287 sender/caller/group names for native banners')

// ── TC-293: video layout ────────────────────────────────────────────────────────────────────────
assert.deepStrictEqual(callLayout(['B'], 'A'), { kind: 'oneToOne', other: 'B' })
assert.deepStrictEqual(callLayout([], 'A'), { kind: 'oneToOne', other: null }, 'waiting: never my video alone in a half tile')
assert.deepStrictEqual(callLayout(['A', 'B'], 'A'), { kind: 'oneToOne', other: 'B' })
assert.deepStrictEqual(callLayout(['B', 'B'], 'A'), { kind: 'oneToOne', other: 'B' })
assert.deepStrictEqual(callLayout(['B', 'C'], 'A'), { kind: 'tiles', others: ['B', 'C'] })
const box = previewSize(400, false)
assert.deepStrictEqual(box, { w: 108, h: 150 })
assert.ok(previewSize(200, false).w <= 200 / 3 + 1)
const area = { w: 400, h: 700, top: 60, bottom: 12, margin: 12 }
assert.deepStrictEqual(cornerPos('tr', box, area), { x: 400 - 108 - 12, y: 60 }, 'top right by default')
assert.deepStrictEqual(cornerPos('bl', box, area), { x: 12, y: 700 - 150 - 12 })
assert.strictEqual(nearestCorner(20, 500, box, area), 'bl')
assert.strictEqual(nearestCorner(300, 70, box, area), 'tr')
assert.strictEqual(isTap(3, -4), true)
assert.strictEqual(isTap(10, 0), false)
ok('TC-293 one-to-one layout for link calls, floating preview corners')

// ── translations ────────────────────────────────────────────────────────────────────────────────
for (const lang of ['te', 'ta', 'hi'] as const) {
  for (const k of Object.keys(chat1130Strings.en).filter((x) => x.startsWith('c30.dm.') || x.startsWith('c30.np.') || x.startsWith('c30.dx.') || x.startsWith('c30.typing.'))) {
    assert.ok((chat1130Strings[lang] as Record<string, string>)[k], `${lang} ${k}`)
  }
  for (const k of ['rcall.flipSelf', 'rcall.cameraOff', 'rcall.waiting']) assert.ok((rCallStrings[lang] as Record<string, string>)[k], `${lang} ${k}`)
  for (const k of ['c30.dm.nameOn', 'c30.dm.youOn', 'c30.dm.nameOff']) for (const ph of ['{date}', '{time}']) assert.ok(chat1130Strings[lang][k as 'c30.dm.nameOn'].includes(ph), `${lang} ${k} ${ph}`)
}
ok('new strings exist in en/te/ta/hi with the placeholders')

console.log(`r1130-qa258: ${n} groups passed`)

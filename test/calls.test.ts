import assert from 'node:assert'
import { toneFor, nextTone, toneDiff, type ToneState, type ToneEvent } from '../src/core/calls/callTones'
import { pickCallerName } from '../src/features/calls/callerName'
import { needsTranslation, remoteVolumeFor, upsertSegment, SpeechQueue, type Segment } from '../src/features/calls/captionPolicy'
import { summarizeStats, qualityLevel, codecOf } from '../src/core/calls/callQuality'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }
const run = (events: ToneEvent[]) => events.reduce<ToneState>((s, e) => nextTone(s, e), { dir: 'none' })

// ---- ringtone / ringback state machine
assert.strictEqual(toneFor(run(['dial'])), 'none'); ok('dialing is silent until a callee device rings')
assert.strictEqual(toneFor(run(['dial', 'remote-alerting'])), 'ringback'); ok('remote alerting → ringback')
for (const end of ['remote-answered', 'media-connected', 'end'] as ToneEvent[]) assert.strictEqual(toneFor(run(['dial', 'remote-alerting', end])), 'none')
ok('ringback stops on answer / media / reject / cancel / timeout (end)')
assert.strictEqual(toneFor(run(['dial', 'remote-alerting', 'remote-answered', 'remote-alerting'])), 'none'); ok('late alerting after answer never restarts ringback')
assert.strictEqual(toneFor(run(['dial', 'incoming'])), 'none'); ok('caller never plays the incoming ringtone')
assert.strictEqual(toneFor(run(['incoming'])), 'ringtone'); ok('incoming → ringtone')
assert.strictEqual(toneFor(run(['incoming', 'answer'])), 'none'); ok('answer stops ringtone')
assert.strictEqual(toneFor(run(['incoming', 'incoming', 'remote-alerting'])), 'ringtone'); ok('duplicate incoming / stray alerting change nothing')
assert.strictEqual(toneFor(run(['incoming', 'end', 'dial', 'remote-alerting'])), 'ringback'); ok('a new call after the previous ended')
assert.deepStrictEqual(toneDiff('ringback', 'ringback'), { stop: [], start: null }); ok('same tone twice → no duplicate playback')
assert.deepStrictEqual(toneDiff('ringtone', 'ringback'), { stop: ['ringtone'], start: 'ringback' }); ok('switching tones stops the old one first (no overlap)')

// ---- caller identity
const W = { notInContacts: 'Not in your contacts', unknownCaller: 'Unknown caller', exiCall: 'ExiWave call' }
assert.strictEqual(pickCallerName({ alias: 'Amma', exiName: 'Ravi', phone: '+919876543210' }, W).title, 'Amma'); ok('your alias wins')
assert.strictEqual(pickCallerName({ addressBookName: 'Ravi Office', exiName: 'Ravi', phone: '+91…' }, W).title, 'Ravi Office'); ok('address-book name (found during the call) beats profile name')
const forged = pickCallerName({ exiName: 'Mom', phone: '+919876543210' }, W)
assert.strictEqual(forged.source, 'exi'); assert.ok(forged.subtitle?.includes('Not in your contacts') && forged.subtitle.includes('+919876543210')); ok('self-chosen name is always marked "not in contacts" with the number (no impersonation)')
assert.strictEqual(pickCallerName({ phone: '+919876543210' }, W).title, '+919876543210'); ok('number when no name')
assert.strictEqual(pickCallerName({ loading: true }, W).title, 'ExiWave call'); ok('while resolving: neutral, never "Unknown"')
assert.strictEqual(pickCallerName({}, W).title, 'Unknown caller'); ok('"Unknown caller" only when nothing resolves')
assert.strictEqual(pickCallerName({ alias: '  ', exiName: 'Sita' }, W).title, 'Sita'); ok('blank names ignored')

// ---- captions / translation policy
assert.ok(!needsTranslation('original', 'original', 'te', 'en')); ok('original captions: no translation call')
assert.ok(needsTranslation('translated', 'original', 'te', 'en')); ok('translated captions translate')
assert.ok(needsTranslation('off', 'translated', 'te', 'en')); ok('spoken translation translates even with captions hidden')
assert.ok(!needsTranslation('both', 'translated', 'en', 'en')); ok('same language: nothing to translate')
assert.strictEqual(remoteVolumeFor('original', true), 1); assert.strictEqual(remoteVolumeFor('translated', true), 0.15); assert.strictEqual(remoteVolumeFor('translated', false), 1)
ok('original voice lowered only while a translation is actually active')
let segs: Segment[] = []
segs = upsertSegment(segs, { seq: 1, text: 'nenu', lang: 'te', final: false, at: 1 })
segs = upsertSegment(segs, { seq: 1, text: 'nenu vastunnanu', lang: 'te', final: true, at: 2 })
segs = upsertSegment(segs, { seq: 1, text: 'nenu', lang: 'te', final: false, at: 3 })
assert.strictEqual(segs.length, 1); assert.strictEqual(segs[0].text, 'nenu vastunnanu'); assert.ok(segs[0].final); ok('partials update, finals stick, late partials ignored')
for (let i = 2; i < 12; i++) segs = upsertSegment(segs, { seq: i, text: 'x' + i, lang: 'te', final: true, at: i })
assert.strictEqual(segs.length, 6); assert.strictEqual(segs[5].seq, 11); ok('bounded caption history')
const q = new SpeechQueue(8000, 2)
q.push(1, 'one', 0); q.push(1, 'one again', 0)
assert.deepStrictEqual(q.next(100), { seq: 1, text: 'one' }); q.push(1, 'one', 200)
assert.strictEqual(q.next(300), null); ok('a segment is never spoken twice')
q.push(2, 'two', 1000); q.push(3, 'three', 1100); q.push(4, 'four', 1200)
assert.strictEqual(q.next(1300)?.seq, 3); ok('backlog capped: oldest dropped, newest kept')
q.clear(); q.push(5, 'five', 0); assert.strictEqual(q.next(9000), null); ok('stale translations are dropped, not read out late')

// ---- quality stats
const stats = [
  { id: 'c1', type: 'codec', mimeType: 'audio/opus' },
  { id: 'in', type: 'inbound-rtp', kind: 'audio', packetsLost: 5, packetsReceived: 995, jitter: 0.012, bytesReceived: 50_000, codecId: 'c1' },
  { id: 'p', type: 'candidate-pair', state: 'succeeded', nominated: true, currentRoundTripTime: 0.084, localCandidateId: 'l' },
  { id: 'l', type: 'local-candidate', candidateType: 'relay' }
]
const s1 = summarizeStats(stats, { bytes: 10_000, at: 0 }, 10_000)
assert.strictEqual(s1.codec, 'opus'); assert.strictEqual(s1.candidateType, 'relay'); assert.strictEqual(s1.rttMs, 84)
assert.strictEqual(s1.jitterMs, 12); assert.strictEqual(s1.packetLossPct, 0.5); assert.strictEqual(s1.bitrateKbps, 32); ok('stats → codec, relay, rtt, jitter, loss, bitrate')
assert.strictEqual(summarizeStats([]).rttMs, null); assert.strictEqual(qualityLevel(summarizeStats([])), null); ok('no stats → unknown, not "good"')
assert.strictEqual(qualityLevel({ rttMs: 80, packetLossPct: 0.5, jitterMs: 12 }), 'good')
assert.strictEqual(qualityLevel({ rttMs: 350, packetLossPct: 1, jitterMs: 10 }), 'weak')
assert.strictEqual(qualityLevel({ rttMs: 100, packetLossPct: 9, jitterMs: 10 }), 'poor'); ok('quality levels')
assert.strictEqual(codecOf('audio/PCMU'), 'pcmu'); assert.strictEqual(codecOf('audio/red'), 'other'); ok('codec whitelist')
console.log(`calls: ${n} checks passed`)

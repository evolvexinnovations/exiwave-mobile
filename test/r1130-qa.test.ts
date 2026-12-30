import './setup'
import assert from 'node:assert'
import { voiceProblem, wakeMicProblem } from '../src/features/exi/voiceErrors'
import { voiceProblemStrings } from '../src/core/i18n/extra/exi1130'
import { leaveOutcome } from '../src/features/groups/leaveModel'
import { leaveStrings } from '../src/core/i18n/extra/leave1130'
import { packForSection, kindOfPack, isCurrent, cacheKey, PickerCache, PICKER_CACHE_MS, failureText } from '../src/features/chat/pickerModel'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ── TC-87: voice problems in plain words ─────────────────────────────────────────────────────────────
for (const c of ['not-allowed', 'service-not-allowed', 'permission']) assert.strictEqual(voiceProblem(c), 'permission', c)
for (const c of ['audio-capture', 'busy']) assert.strictEqual(voiceProblem(c), 'micUnavailable', c)
assert.strictEqual(voiceProblem('interrupted'), 'interrupted')
assert.strictEqual(voiceProblem('network'), 'network')
assert.strictEqual(voiceProblem('language-not-supported'), 'language')
for (const c of ['client', 'unknown', 'bad-grammar', 'java.lang.RuntimeException: error reading audio buffer', '', null, undefined]) assert.strictEqual(voiceProblem(c as string), 'init', String(c))
ok('engine errors → permission / microphone unavailable / interrupted / couldn’t start')

assert.strictEqual(wakeMicProblem('ok'), null)
assert.strictEqual(wakeMicProblem(null), null)
assert.strictEqual(wakeMicProblem('interrupted'), null, 'retrying by itself: nothing to say')
assert.strictEqual(wakeMicProblem('permission'), 'permission')
assert.strictEqual(wakeMicProblem('busy'), 'micUnavailable')
assert.strictEqual(wakeMicProblem('unsupported'), 'init')
ok('Hey Exi service state → message (or none)')

const en = voiceProblemStrings.en
assert.strictEqual(en.permission, 'Microphone permission is required.')
assert.strictEqual(en.micUnavailable, 'Microphone is currently unavailable.')
assert.strictEqual(en.init, 'Unable to initialize voice recognition. Please try again.')
assert.strictEqual(en.interrupted, 'Voice recognition was interrupted. Please try again.')
for (const lang of ['en', 'te', 'ta', 'hi'] as const) for (const k of Object.keys(en) as (keyof typeof en)[]) {
  const v = voiceProblemStrings[lang][k]
  assert.ok(v?.trim(), `${lang} ${k}`)
  assert.ok(!/exception|vosk|audiorecord|buffer|java/i.test(v), `${lang} ${k}: no technical text`)
}
ok('voice messages as asked, en / te / ta / hi, no technical words')

// ── TC-97: leave group ──────────────────────────────────────────────────────────────────────────────
assert.strictEqual(leaveOutcome('NOT_FOUND'), 'alreadyLeft', 'an earlier leave got through')
for (const k of ['NETWORK', 'SERVER', 'CONFLICT', 'FORBIDDEN', 'UNAUTHENTICATED', null, undefined]) assert.strictEqual(leaveOutcome(k as string), 'failed', String(k))
ok('leave: "not found" = already left; offline / server / community-managed = stay in the group')
assert.strictEqual(leaveStrings.en['leave.title'], 'Leave Group?')
assert.strictEqual(leaveStrings.en['leave.body'], 'Are you sure you want to leave this group?')
assert.strictEqual(leaveStrings.en['leave.cancel'], 'Cancel')
assert.strictEqual(leaveStrings.en['leave.confirm'], 'Leave Group')
assert.strictEqual(leaveStrings.en['leave.done'], 'You left the group successfully.')
for (const lang of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(leaveStrings.en) as (keyof typeof leaveStrings.en)[]) assert.ok(leaveStrings[lang][k]?.trim(), `${lang} ${k}`)
ok('leave dialog wording as asked, in four languages')

// ── TC-119: emoji panel sections ────────────────────────────────────────────────────────────────────
assert.strictEqual(packForSection('gifs', true), -2)
assert.strictEqual(packForSection('stickers', true), -1)
assert.strictEqual(packForSection('stickers', false), 0)
assert.strictEqual(packForSection('saved', true), -3)
assert.strictEqual(kindOfPack(-2), 'gifs')
assert.strictEqual(kindOfPack(-1), 'stickers')
assert.strictEqual(kindOfPack(-3), null, 'favourites never call the server')
assert.strictEqual(kindOfPack(0), null, 'built-in packs never call the server')
ok('each section maps to its own grid; favourites and built-in packs are local')

// Rapid switching: GIFs request (1) → Stickers request (2) → GIFs answer arrives late: ignored.
let latest = 0
const gifReq = ++latest
const stickerReq = ++latest
assert.strictEqual(isCurrent(gifReq, latest), false, 'late GIF answer is dropped')
assert.strictEqual(isCurrent(stickerReq, latest), true)
ok('a late answer never lands in the wrong section (switching while loading)')

const cache = new PickerCache<string[]>()
assert.strictEqual(cacheKey('gifs', '  Cat '), 'gifs:cat')
assert.notStrictEqual(cacheKey('gifs', ''), cacheKey('stickers', ''), 'GIFs and stickers kept apart')
cache.set('gifs:', ['a'], 0)
assert.deepStrictEqual(cache.get('gifs:', PICKER_CACHE_MS), ['a'], 'switching back within 5 min: no new request')
assert.strictEqual(cache.get('gifs:', PICKER_CACHE_MS + 1), undefined, 'refreshed after 5 min')
for (let i = 0; i < 100; i++) cache.set(`stickers:${i}`, [String(i)], 1)
assert.ok(cache.size <= 30, 'bounded')
assert.deepStrictEqual(cache.get('stickers:99', 2), ['99'], 'newest kept')
ok('results cached per section + search; bounded')

assert.strictEqual(failureText(true, false), 'offline')
assert.strictEqual(failureText(true, true), 'offline')
assert.strictEqual(failureText(false, true), 'unavailable')
assert.strictEqual(failureText(false, false), 'retry')
ok('GIF failures: offline / not available / tap to retry — no raw error text')

console.log(`QA 30 Nov (TC-87/97/119): ${n} checks passed`)

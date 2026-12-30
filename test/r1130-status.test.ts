import './setup'
import assert from 'node:assert'
import { graphemes, countChars, charLimit, clampChars, clampWithNotice, statusTextSizeFor, statusTextSize, uploadPercent, videoNeedsPreparing, MAX_VIDEO_SECONDS, MAX_VIDEO_BYTES, TEXT_MAX_CHARS } from '../src/features/status/statusRules'
import { soundPlan } from '../src/features/media/videoSoundModel'
import { listIndexOf, previousOf, distanceFromLatest, rememberAnchor, openingPosition, anchorFromVisible, ANCHOR_TTL_MS, __clearAnchors } from '../src/features/chat/chatScrollModel'
import { connectionNotice } from '../src/features/calls/recoveryModel'
import { status1130Strings } from '../src/core/i18n/extra/status1130'
import { callStrings } from '../src/core/i18n/extra/call1130'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ── TC-159: characters as people see them ──────────────────────────────────────────────────────────
assert.strictEqual(countChars('hello'), 5)
assert.strictEqual(countChars('క్ష'), 1, 'Telugu conjunct')
assert.strictEqual(countChars('కి'), 1, 'Telugu letter + vowel sign')
assert.strictEqual(countChars('తెలుగు'), 3)
assert.strictEqual(countChars('क्षत्रिय'), 3, 'Hindi conjuncts')
assert.strictEqual(countChars('नमस्ते'), 3)
assert.strictEqual(countChars('தமிழ்'), 3, 'Tamil pulli stays with its letter')
assert.strictEqual(countChars('👨‍👩‍👧'), 1, 'ZWJ family')
assert.strictEqual(countChars('👍🏽'), 1, 'skin tone')
assert.strictEqual(countChars('🇮🇳🇺🇸'), 2, 'two flags')
assert.strictEqual(countChars('1️⃣'), 1, 'keycap')
assert.strictEqual(countChars('❤️'), 1, 'variation selector')
assert.strictEqual(countChars('é'), 1, 'e + combining accent')
assert.strictEqual(countChars('a\r\nb'), 3, 'CR LF is one line break')
assert.strictEqual(countChars('a\n\nb'), 4, 'each line break counts')
assert.strictEqual(countChars(''), 0)
assert.strictEqual(graphemes('అమ్మ👋🏽').join(''), 'అమ్మ👋🏽', 'segments re-join to the same text')
ok('characters counted as seen: Telugu/Hindi conjuncts, emoji sequences, flags, line breaks')

assert.strictEqual(TEXT_MAX_CHARS, 700, 'the existing product limit is kept (one limit everywhere)')
const l0 = charLimit('a'.repeat(100), 700)
assert.deepStrictEqual([l0.count, l0.left, l0.state], [100, 600, 'normal'])
assert.strictEqual(charLimit('a'.repeat(600), 700).state, 'near')
assert.strictEqual(charLimit('a'.repeat(599), 700).state, 'normal')
const lr = charLimit('క్ష'.repeat(700), 700)
assert.deepStrictEqual([lr.count, lr.left, lr.state, lr.reached], [700, 0, 'reached', true], '700 Telugu conjuncts = 700')
ok('counter: n / 700, warning in the last 100, "limit reached" at 700')

assert.strictEqual(clampChars('👨‍👩‍👧'.repeat(3), 2), '👨‍👩‍👧👨‍👩‍👧', 'never splits an emoji')
assert.strictEqual(clampChars('క్ష'.repeat(3), 2), 'క్షక్ష', 'never splits a conjunct')
assert.deepStrictEqual(clampWithNotice('abc', 3), { text: 'abc', cut: false })
assert.deepStrictEqual(clampWithNotice('abcd', 3), { text: 'abc', cut: true }, 'cut is reported (the person is told)')
assert.strictEqual(countChars(clampChars('😀'.repeat(800), 700)), 700)
ok('input stops at the limit; pasted extra is cut at a whole character and reported');

const many = Array.from({ length: 25 }, () => 'hi').join('\n')
assert.ok(statusTextSizeFor(many).fontSize < statusTextSize(countChars(many)).fontSize, 'many short lines → smaller font')
assert.strictEqual(statusTextSizeFor('x'.repeat(700)).fontSize, 16)
assert.strictEqual(statusTextSizeFor('Hello').fontSize, 34)
ok('long text and many lines use the small font (no clipping)')

// ── TC-151: 60 s videos, larger files, progress ────────────────────────────────────────────────────
assert.strictEqual(MAX_VIDEO_SECONDS, 60)
assert.strictEqual(videoNeedsPreparing(60_000, 10_000_000), false, '60 s fits')
assert.strictEqual(videoNeedsPreparing(60_400, 10_000_000), false, 'half a second of slack')
assert.strictEqual(videoNeedsPreparing(61_000, 10_000_000), true, 'longer → trim')
assert.strictEqual(videoNeedsPreparing(30_000, 40 * 1024 * 1024), true, 'relay limit when storage is off')
assert.strictEqual(videoNeedsPreparing(30_000, 40 * 1024 * 1024, 50 * 1024 * 1024 - 64), false, '40 MB posts as it is when the server takes 50 MB')
assert.strictEqual(MAX_VIDEO_BYTES, 25 * 1024 * 1024 - 64)
for (const [f, p] of [[0, 0], [0.424, 42], [1, 100], [1.5, 100], [-1, 0], [NaN, 0]] as const) assert.strictEqual(uploadPercent(f), p)
ok('60 s limit, larger uploads when the server offers storage, progress %')

assert.deepStrictEqual(soundPlan('idle'), { setMediaMode: true, mixing: 'doNotMix' }, 'preview: media audio + focus')
assert.deepStrictEqual(soundPlan('ended'), { setMediaMode: true, mixing: 'doNotMix' })
assert.deepStrictEqual(soundPlan(null), { setMediaMode: true, mixing: 'doNotMix' })
assert.deepStrictEqual(soundPlan('active'), { setMediaMode: false, mixing: 'mixWithOthers' }, 'in a call: never touches the call audio')
assert.deepStrictEqual(soundPlan('outgoing'), { setMediaMode: false, mixing: 'mixWithOthers' })
ok('preview sound: media mode outside calls, never during a call')

// ── TC-141: chat opens at the right message ────────────────────────────────────────────────────────
assert.strictEqual(listIndexOf(5, 4), 0, 'newest is list item 0 (bottom)')
assert.strictEqual(listIndexOf(5, 0), 4)
assert.strictEqual(listIndexOf(5, 5), -1)
const inverted = ['m5', 'm4', 'm3']
assert.strictEqual(previousOf(inverted, 0), 'm4', 'the message above the newest is the previous one')
assert.strictEqual(previousOf(inverted, 2), undefined)
assert.strictEqual(distanceFromLatest(0), 0)
assert.strictEqual(distanceFromLatest(-12), 0, 'overscroll')
assert.strictEqual(distanceFromLatest(340), 340)
ok('inverted list: index mapping, date chips, distance from the latest')

__clearAnchors()
const ids = ['m9', 'm8', 'gif7', 'm6', 'm5']
assert.deepStrictEqual(openingPosition('c1', ids, 0), { kind: 'latest' }, 'first open: latest')
rememberAnchor('c1', 'm8', true, 0)
assert.deepStrictEqual(openingPosition('c1', ids, 1), { kind: 'latest' }, 'was at the latest: reopens at the latest (not the GIF)')
rememberAnchor('c1', 'm6', false, 0)
assert.deepStrictEqual(openingPosition('c1', ids, 1000), { kind: 'anchor', index: 3, messageId: 'm6' }, 'scrolled up: same message, by id')
assert.deepStrictEqual(openingPosition('c1', ['n1', ...ids], 1000), { kind: 'anchor', index: 4, messageId: 'm6' }, 'new messages arrived: still the same message')
assert.deepStrictEqual(openingPosition('c1', ['m9', 'm8'], 1000), { kind: 'latest' }, 'message gone: latest')
assert.deepStrictEqual(openingPosition('c1', ids, ANCHOR_TTL_MS + 1), { kind: 'latest' }, 'old anchor: latest')
rememberAnchor('c2', 'm9', false, 0)
assert.deepStrictEqual(openingPosition('c2', ids, 1), { kind: 'latest' }, 'the newest message itself = latest')
assert.strictEqual(anchorFromVisible(['a', 'b', 'c']), 'b')
assert.strictEqual(anchorFromVisible(['a', 'b']), 'a')
assert.strictEqual(anchorFromVisible([]), null)
ok('reopen position remembered by message id, never a pixel offset')

// ── TC-140: connection feedback during a call / screen share ───────────────────────────────────────
const base = { phase: 'active', reconnecting: false, recovery: 'none' as const, peerInterrupted: false }
assert.strictEqual(connectionNotice(base), 'none')
assert.strictEqual(connectionNotice({ ...base, reconnecting: true }), 'interrupted')
assert.strictEqual(connectionNotice({ ...base, reconnecting: true, recovery: 'waiting' }), 'waiting')
assert.strictEqual(connectionNotice({ ...base, recovery: 'failed' }), 'failed')
assert.strictEqual(connectionNotice({ ...base, recovery: 'shareAgain' }), 'shareAgain')
assert.strictEqual(connectionNotice({ ...base, peerInterrupted: true }), 'peer')
assert.strictEqual(connectionNotice({ ...base, phase: 'ended', recovery: 'failed' }), 'none', 'nothing after the call')
ok('connection states: interrupted → waiting → back / failed; the other person dropping')

const en = callStrings.en
assert.strictEqual(en['cut.title'], 'Connection Interrupted')
assert.strictEqual(en['cut.share'], 'Your internet connection was lost. Screen sharing will resume when the connection is restored.')
assert.strictEqual(status1130Strings.en['sx.text.reached'], 'You have reached the maximum character limit.')
for (const lang of ['te', 'ta', 'hi'] as const) {
  for (const k of Object.keys(status1130Strings.en) as (keyof typeof status1130Strings.en)[]) assert.ok(status1130Strings[lang][k]?.trim(), `${lang} ${k}`)
  for (const k of Object.keys(en) as (keyof typeof en)[]) assert.ok(callStrings[lang][k]?.trim(), `${lang} ${k}`)
}
ok('wording as asked; four languages')

console.log(`QA 30 Nov (TC-140/141/151/159): ${n} checks passed`)

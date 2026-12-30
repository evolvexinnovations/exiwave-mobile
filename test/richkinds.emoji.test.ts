import assert from 'node:assert'
import { accuracyText, contactInitial, mapsLinks, nextChoices, osmEmbedUrl, richKindOf, richPreview, tallyPoll, uniqueChoices, validatePollDraft } from '../src/features/chat/richKinds'
import { isSingleEmoji, notoCode } from '../src/features/chat/emojiCode'

let passed = 0
const ok = (n: string) => { passed++; console.log('  ✓', n) }
const poll = (o: Partial<any> = {}) => ({ question: 'Q?', options: ['a', 'b', 'c'], multi: false, votes: {}, ...o }) as any

// richKindOf / preview
assert.strictEqual(richKindOf(null), null)
assert.strictEqual(richKindOf({ kind: 'location', location: { lat: 1, lng: 2 } } as any), 'location')
assert.strictEqual(richKindOf({ kind: 'location', location: { lat: NaN, lng: 2 } } as any), null)
assert.strictEqual(richKindOf({ kind: 'poll', poll: poll({ options: ['only'] }) } as any), null)
assert.strictEqual(richKindOf({ kind: 'contact', contact: { name: 'A', phones: 'x' } } as any), null); ok('richKindOf validates')
assert.strictEqual(richPreview({ kind: 'location', location: { lat: 1, lng: 2 } } as any), '📍 Location')
assert.strictEqual(richPreview({ kind: 'location', location: { lat: 1, lng: 2, label: 'Home' } } as any), '📍 Location · Home')
assert.strictEqual(richPreview({ kind: 'contact', contact: { name: '', phones: ['+911'] } } as any), '👤 Contact: +911')
assert.strictEqual(richPreview({ kind: 'poll', poll: poll() } as any), '📊 Poll: Q?')
assert.strictEqual(richPreview({ text: 'hi' } as any), null); ok('richPreview')

// urls
assert.ok(osmEmbedUrl(12.5, 77.5).includes('marker=12.5%2C77.5'))
assert.strictEqual(mapsLinks(1, 2).geo, 'geo:1,2?q=1,2')
assert.strictEqual(mapsLinks(1, 2, 'A B').geo, 'geo:1,2?q=1,2(A%20B)'); ok('map urls')
assert.strictEqual(accuracyText(12.4), '±12 m'); assert.strictEqual(accuracyText(1500), '±1.5 km')
assert.strictEqual(accuracyText(0), null); assert.strictEqual(accuracyText(undefined), null); assert.strictEqual(accuracyText(NaN), null); ok('accuracyText')
assert.strictEqual(contactInitial('  bob'), 'B'); assert.strictEqual(contactInitial(' '), '?'); ok('contactInitial')

// polls
assert.deepStrictEqual(uniqueChoices([2, 2, 9, -1, 1.5, 0], 3, true), [0, 2])
assert.deepStrictEqual(uniqueChoices([2, 0], 3, false), [2])
assert.deepStrictEqual(uniqueChoices(undefined, 3, true), []); ok('uniqueChoices')
const t = tallyPoll(poll({ multi: true, votes: { u1: [0, 1], u2: [1], u3: [7], u4: [] } }))
assert.deepStrictEqual(t.counts, [1, 2, 0]); assert.strictEqual(t.totalVoters, 2); assert.deepStrictEqual(t.voters[1], ['u1', 'u2']); ok('tallyPoll ignores invalid voters')
assert.deepStrictEqual(nextChoices([1], 1, false), []); assert.deepStrictEqual(nextChoices([1], 2, false), [2])
assert.deepStrictEqual(nextChoices([2], 0, true), [0, 2]); assert.deepStrictEqual(nextChoices([0, 2], 0, true), [2]); ok('nextChoices')
assert.deepStrictEqual(validatePollDraft(' ', ['a', 'b'], false, false), { error: 'question' })
assert.deepStrictEqual(validatePollDraft('q', ['a', ' '], false, false), { error: 'options' })
assert.deepStrictEqual(validatePollDraft('q', Array(9).fill(0).map((_, i) => 'o' + i), false, false), { error: 'options' })
assert.deepStrictEqual(validatePollDraft('q', ['A', 'a'], false, false), { error: 'duplicate' })
const v = validatePollDraft('q', [' x ', 'y'], true, true) as any
assert.deepStrictEqual(v.poll, { question: 'q', options: ['x', 'y'], multi: true, anonymous: true })
assert.strictEqual((validatePollDraft('q', ['x', 'y'], false, false) as any).poll.anonymous, undefined); ok('validatePollDraft')

// emoji
assert.strictEqual(notoCode('😀'), '1f600')
assert.strictEqual(notoCode('❤️'), '2764_fe0f'); assert.strictEqual(notoCode('❤️', false), '2764')
assert.strictEqual(notoCode('🧑‍💻'), '1f9d1_200d_1f4bb'); ok('notoCode')
for (const e of ['😀', '❤️', '👍🏽', '🇮🇳', '🧑‍💻', '1️⃣']) assert.ok(isSingleEmoji(e), e)
for (const e of ['hi', '', undefined, '😀 hi', '12', 'a😀', '😀😀😀😀😀😀😀😀😀😀😀']) assert.ok(!isSingleEmoji(e as any), String(e)); ok('isSingleEmoji')

console.log(`richkinds/emoji: ${passed} groups passed`)

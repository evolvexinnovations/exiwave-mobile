import assert from 'node:assert'
import { readFileSync } from 'node:fs'
import { audienceFor, assertAudience } from '../src/features/status/audience'
import { isMissedCall, groupMissed } from '../src/features/calls/callHistory'
import { insertAt, backspaceAt, pushRecent, splitGraphemes, EMOJI, EMOJI_CATEGORIES } from '../src/features/chat/emojiData'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ---- status privacy
assert.deepStrictEqual(audienceFor({ mode: 'CONTACTS', except: ['a'], only: ['b'] }), { audience: 'CONTACTS' }); ok('my contacts ignores the lists')
assert.deepStrictEqual(audienceFor({ mode: 'CONTACTS_EXCEPT', except: ['a', 'b'], only: [] }), { audience: 'CONTACTS_EXCEPT', audienceUserIds: ['a', 'b'] }); ok('contacts except sends the excluded ids')
assert.deepStrictEqual(audienceFor({ mode: 'CONTACTS_EXCEPT', except: [], only: [] }), { audience: 'CONTACTS' }); ok('except nobody = all contacts')
assert.deepStrictEqual(audienceFor({ mode: 'SELECTED', except: [], only: ['c'] }), { audience: 'SELECTED', audienceUserIds: ['c'] }); ok('only share with sends the chosen ids')
assert.throws(() => assertAudience(audienceFor({ mode: 'SELECTED', except: [], only: [] })), /NO_AUDIENCE/); ok('only share with nobody is refused before posting')
assertAudience({ audience: 'CONTACTS' }); ok('contacts audience passes')

// ---- missed calls
const call = (o: Partial<Parameters<typeof isMissedCall>[0]>) => ({ outgoing: false, endReason: null, acceptedAt: null, connectedAt: null, state: 'ENDED' as const, ...o })
for (const r of ['CANCELLED', 'TIMEOUT', 'BUSY', 'FAILED', 'DECLINED']) assert.strictEqual(isMissedCall(call({ endReason: r })), true, r)
ok('incoming unanswered (cancelled/timeout/busy/failed/declined) = missed')
assert.strictEqual(isMissedCall(call({ endReason: 'COMPLETED', acceptedAt: '2026-10-01T00:00:00Z' })), false); ok('answered call is not missed')
assert.strictEqual(isMissedCall(call({ endReason: 'COMPLETED' })), true); ok('ended without being accepted = missed')
assert.strictEqual(isMissedCall(call({ outgoing: true, endReason: 'TIMEOUT' })), false); ok('my own unanswered outgoing call is not a missed call')
assert.strictEqual(isMissedCall(call({ state: 'RINGING' })), false); ok('still ringing is not missed yet')
const me = 'me'
const c = (id: string, from: string, media: 'AUDIO' | 'VIDEO' = 'AUDIO') => ({ id, callerId: from, calleeId: me, media, createdAt: '2026-10-01T00:00:00Z' })
const g = groupMissed([c('1', 'a'), c('2', 'a'), c('3', 'b'), c('4', 'a'), c('5', 'a', 'VIDEO')], me)
assert.deepStrictEqual(g.map((x) => [x.call.id, x.count]), [['1', 2], ['3', 1], ['4', 1], ['5', 1]]); ok('back-to-back missed calls from one person collapse with a count')

// ---- emoji
assert.deepStrictEqual(insertAt('hello', { start: 5, end: 5 }, '😀'), { text: 'hello😀', caret: 7 }); ok('emoji appended at caret')
assert.deepStrictEqual(insertAt('hello', { start: 1, end: 4 }, '👍'), { text: 'h👍o', caret: 3 }); ok('emoji replaces the selected range')
assert.deepStrictEqual(insertAt('hi', null, '❤️'), { text: 'hi❤️', caret: 4 }); ok('no selection yet → appended')
assert.strictEqual(backspaceAt('hi😀', null).text, 'hi'); ok('backspace removes a whole emoji (surrogate pair)')
assert.strictEqual(backspaceAt('ok❤️', null).text, 'ok'); ok('backspace removes emoji + variation selector')
assert.strictEqual(backspaceAt('a👨‍👩‍👧', null).text, 'a'); ok('backspace removes a whole ZWJ family')
assert.strictEqual(backspaceAt('x🇮🇳', null).text, 'x'); ok('backspace removes a whole flag')
assert.strictEqual(backspaceAt('abc', { start: 1, end: 1 }).text, 'bc'); ok('backspace at caret mid-text')
assert.deepStrictEqual(backspaceAt('', null), { text: '', caret: 0 }); ok('backspace on empty is a no-op')
assert.strictEqual(splitGraphemes('👍🏽a').length, 2); ok('skin tone stays with its emoji')
{
  // Hermes (Android) has no Intl.Segmenter: the fallback splitter must give the same answers.
  const I = Intl as unknown as { Segmenter?: unknown }
  const saved = I.Segmenter
  I.Segmenter = undefined
  try {
    for (const [input, want] of [['hi😀', 'hi'], ['ok❤️', 'ok'], ['a👨‍👩‍👧', 'a'], ['x🇮🇳', 'x'], ['y👍🏽', 'y'], ['z1️⃣', 'z'], ['🇮🇳🇮🇳', '🇮🇳']] as const) assert.strictEqual(backspaceAt(input, null).text, want, input)
  } finally { I.Segmenter = saved }
  ok('backspace works without Intl.Segmenter (Hermes fallback)')
}
assert.deepStrictEqual(pushRecent(['a', 'b', 'c'], 'b'), ['b', 'a', 'c']); ok('recent: most recent first, no duplicates')
assert.strictEqual(pushRecent(Array.from({ length: 40 }, (_, i) => String(i)), 'x').length, 32); ok('recent capped at 32')
for (const cat of EMOJI_CATEGORIES) assert.ok(EMOJI[cat.key].length >= 80, cat.key)
ok('every emoji category is populated')
assert.ok(EMOJI.smileys.every((e) => e.trim().length > 0 && !/[A-Za-z]/.test(e))); ok('emoji data has no stray text')

// ---- i18n: every language has every wave8 key
const src = readFileSync(new URL('../src/core/i18n/extra/wave8.ts', import.meta.url), 'utf8')
const block = (name: string) => src.slice(src.indexOf(`const ${name}`), src.indexOf('\n}', src.indexOf(`const ${name}`)))
const keys = (b: string) => [...b.matchAll(/'(w8\.[a-zA-Z.]+)':/g)].map((m) => m[1]).sort()
const enKeys = keys(block('en'))
for (const l of ['te', 'ta', 'hi']) assert.deepStrictEqual(keys(block(l)), enKeys, l)
ok(`te/ta/hi translate all ${enKeys.length} new strings`)

console.log(`wave8: ${n} checks passed`)

// ---- Exi in-app player start page
import('../src/features/exi/playerUrl').then(({ playerStartUrl, spotifyAppUri }) => {
  let m = 0
  const okp = (name: string) => { m++; console.log('  ✓ ' + name) }
  assert.strictEqual(playerStartUrl('youtube', 'songs', 'https://m.youtube.com/results?search_query=songs'), 'https://m.youtube.com/results?search_query=songs'); okp('youtube search opens the results page in-app')
  assert.strictEqual(playerStartUrl('youtube', 'naatu', undefined, 'OsU0CGZoV8E'), 'https://m.youtube.com/watch?v=OsU0CGZoV8E&autoplay=1'); okp('a server-picked video plays directly')
  assert.strictEqual(playerStartUrl('youtube', 'x', undefined, 'bad id"><'), 'https://m.youtube.com/results?search_query=x'); okp('junk video ids are ignored')
  assert.strictEqual(playerStartUrl('youtube', 'a b', 'https://evil.example/x'), 'https://m.youtube.com/results?search_query=a%20b'); okp('only YouTube urls are trusted')
  assert.strictEqual(playerStartUrl('spotify', 'telugu hits'), 'https://open.spotify.com/search/telugu%20hits'); okp('spotify opens its web player search')
  assert.strictEqual(playerStartUrl('spotify', 'naatu', 'https://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp'), 'https://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp'); okp('a server-picked Spotify song opens directly')
  assert.strictEqual(spotifyAppUri('naatu', 'https://open.spotify.com/track/3n3Ppam7vgaVa1iaRUc9Lp'), 'spotify:track:3n3Ppam7vgaVa1iaRUc9Lp'); okp('hand-off opens that song in the Spotify app')
  assert.strictEqual(spotifyAppUri('telugu hits'), 'spotify:search:telugu%20hits'); okp('no song found: hand-off opens the search')
  console.log(`player: ${m} checks passed`)
})

// ---- Exi: the wake phrase is never part of the request
import('../src/features/exi/transcript').then(({ stripWakePhrase }) => {
  let m = 0
  const okt = (name: string) => { m++; console.log('  ✓ ' + name) }
  assert.strictEqual(stripWakePhrase('sexy call Mom'), 'call Mom'); okt('"sexy call Mom" → "call Mom"')
  assert.strictEqual(stripWakePhrase('Hey sexy, play songs on YouTube'), 'play songs on YouTube'); okt('"Hey sexy, …" stripped')
  assert.strictEqual(stripWakePhrase('hey Exi remind me at 6'), 'remind me at 6'); okt('"hey Exi …" stripped')
  assert.strictEqual(stripWakePhrase('Hey exit what is the time'), 'what is the time'); okt('"hey exit" mishearing stripped')
  assert.strictEqual(stripWakePhrase('hey sexy'), ''); okt('wake phrase alone → nothing to do')
  assert.strictEqual(stripWakePhrase('a cab to the airport'), 'a cab to the airport'); okt('ordinary "a …" sentence kept')
  assert.strictEqual(stripWakePhrase('AC repair near me'), 'AC repair near me'); okt('ordinary "AC …" sentence kept')
  assert.strictEqual(stripWakePhrase('call Ravi'), 'call Ravi'); okt('no wake phrase → unchanged')
  assert.strictEqual(stripWakePhrase('exit the app'), 'exit the app'); okt('"exit …" without "hey" is a normal sentence'); assert.strictEqual(stripWakePhrase('a exi set an alarm for 6'), 'set an alarm for 6'); okt('"a exi …" stripped')
  console.log(`exi transcript: ${m} checks passed`)
})

// ---- community work email pre-check
import('../src/features/communities/workEmail').then(({ isPersonalEmail }) => {
  assert.strictEqual(isPersonalEmail('ravi@Gmail.com'), true)
  assert.strictEqual(isPersonalEmail('ravi@yahoo.co.in'), true)
  assert.strictEqual(isPersonalEmail('ravi@outlook.in'), true)
  assert.strictEqual(isPersonalEmail('ravi@telangana.gov.in'), false)
  assert.strictEqual(isPersonalEmail('hr@acme.co.in'), false)
  console.log('work email: 5 checks passed')
})

import('../src/features/backup/nudge').then(({ backupNudgeState }) => {
  const now = 1_000_000
  assert.strictEqual(backupNudgeState({ hasPassword: false, snoozedUntil: 0, noneFoundOnInstall: false, now }), 'setup')
  assert.strictEqual(backupNudgeState({ hasPassword: true, snoozedUntil: 0, noneFoundOnInstall: true, now }), null)
  assert.strictEqual(backupNudgeState({ hasPassword: false, snoozedUntil: now + 1, noneFoundOnInstall: false, now }), null)
  assert.strictEqual(backupNudgeState({ hasPassword: false, snoozedUntil: now + 1, noneFoundOnInstall: true, now }), 'noneFound')
  console.log('backup nudge: 4 checks passed')
})

// ---- backup recovery key: accept it however it was saved
import('../src/features/backup/recoveryKey').then(({ keyToRecoveryString, recoveryStringToKey }) => {
  const key = new Uint8Array(32).map((_, i) => (i * 37 + 11) & 0xff)
  const shown = keyToRecoveryString(key)
  const same = (s: string) => { const k = recoveryStringToKey(s); return !!k && k.every((b, i) => b === key[i]) }
  assert.ok(same(shown)); assert.ok(same(shown.toUpperCase())); assert.ok(same(shown.replace(/ /g, '')))
  assert.ok(same(`ExiWave backup recovery key:\n${shown}`), 'whole shared message')
  assert.ok(same(`ExiWave బ్యాకప్ రికవరీ కీ:\n${shown}\n`), 'shared message in Telugu')
  assert.ok(same(shown.replace(/ /g, '-')), 'dashes')
  assert.ok(same(shown.replace(/ /g, '\n')), 'line breaks')
  assert.ok(same(shown.replace(/0/g, 'O')), 'O typed for 0')
  const flat = shown.replace(/ /g, '')
  assert.ok(same(flat.replace(/(.{3})/g, '$1 ')), 'spaces every 3 characters')
  assert.ok(same(flat.split('').join(' ')), 'a space between every character')
  assert.ok(same(`  ${flat.slice(0, 10)}   ${flat.slice(10, 33)}\n\n ${flat.slice(33)}  `), 'random spaces and blank lines')
  assert.ok(same(`ExiWave backup recovery key ${flat.slice(0, 7)} ${flat.slice(7)}`), 'label without colon + odd spacing')
  assert.strictEqual(recoveryStringToKey(shown.slice(0, 50)), null)
  assert.strictEqual(recoveryStringToKey('hello'), null)
  console.log('recovery key: 14 checks passed')
})

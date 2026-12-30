import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { searchLanguages, LANGUAGE_CODES, LANGUAGE_NATIVE } from '../src/features/chat/languages'
import { mentionMessages } from '../src/features/home/mentionsModel'

// 15 Dec (owner): Languages I speak = search with suggestions.
assert.deepEqual(searchLanguages(''), [])
const a = searchLanguages('a')
assert.deepEqual(a.slice(0, 2), ['ar', 'as'], 'names starting with "a" first, A-Z')
assert.ok(a.length <= 8)
assert.deepEqual(searchLanguages('tel'), ['te'])
assert.deepEqual(searchLanguages('TE').slice(0, 1), ['te'], 'code match, case-insensitive')
assert.deepEqual(searchLanguages('తెలు'), ['te'], 'own-script name')
assert.deepEqual(searchLanguages('हिन्'), ['hi'])
assert.ok(!searchLanguages('tel', ['te']).includes('te'), 'picked ones left out')
assert.deepEqual(searchLanguages('zzz'), [])
for (const c of LANGUAGE_CODES) assert.ok(LANGUAGE_NATIVE[c], `native name for ${c}`)
const prof = readFileSync(new URL('../src/app/settings/profile.tsx', import.meta.url), 'utf8')
assert.match(prof, /<LanguagePicker value=\{langs \?\? normalizeLanguages\(me\.data\?\.languages\)\} onChange=\{setLangs\} \/>/)
assert.ok(!prof.includes('LANGUAGE_CODES.map'), 'no wall of chips')

// 15 Dec (owner): Mentions tab lists the messages, not whole chats.
const now = Date.parse('2026-12-15T10:00:00Z')
const msg = (id: string, at: string, extra: Record<string, unknown> = {}) => ({ id, senderId: 'u2', fromMe: false, sentAt: at, state: 'delivered', body: { text: id }, ...extra })
const list = mentionMessages({
  'group:g1': [msg('old', '2026-10-01T00:00:00Z', { body: { mentions: ['me'] } }), msg('m1', '2026-12-14T09:00:00Z', { body: { mentions: ['ME'] } }), msg('plain', '2026-12-14T10:00:00Z')],
  'group:g2': [msg('all', '2026-12-15T08:00:00Z', { state: 'read', body: { mentionAll: true } }), msg('mine', '2026-12-15T09:00:00Z', { fromMe: true, body: { mentions: ['me'] } }), msg('gone', '2026-12-15T09:30:00Z', { deleted: true, body: { mentions: ['me'] } })]
}, 'me', now)
assert.deepEqual(list.map((m) => m.msg.id), ['all', 'm1'], 'only mentions, newest first, 30 days, not mine/deleted')
assert.deepEqual(list.map((m) => m.unread), [false, true])
assert.equal(list[1]!.key, 'group:g1')
const idx = readFileSync(new URL('../src/app/(tabs)/index.tsx', import.meta.url), 'utf8')
assert.match(idx, /fixed === 'Mentions' \? \(\s*\/\* 15 Dec/)
assert.match(idx, /params: \{ id: id!, kind: kind === 'group' \? 'group' : 'direct', msg: item\.msg\.id \}/, 'tap jumps to the message')
// 15 Dec (owner): "unable to view my profile" — my photo opens full screen; Edit profile links to my profile as others see it.
const settings = readFileSync(new URL('../src/app/settings/index.tsx', import.meta.url), 'utf8')
assert.match(settings, /usePhotoUi\.getState\(\)\.openFull\(\{ kind: 'direct', id: userId/)
assert.match(prof, /usePhotoUi\.getState\(\)\.openFull\(\{ kind: 'direct', id: userId/)
// 28 Dec (tester row 28): Edit profile has no "View my profile" button any more; the photo opens View / Change / Remove.
assert.match(prof, /setPhotoSheet\(true\)/)
console.log('mentions-langs-1215: ok')

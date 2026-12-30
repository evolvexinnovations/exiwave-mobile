import './setup'
import assert from 'node:assert'
import { canEditMessage, EDIT_WINDOW_MS, quoteSnippet, QUOTE_MAX, showJumpButton, unreadSince, badgeText, reactionRows, reactionTabs, callCardsFor, callDurationLabel, isCallCardId, CALL_CARD_PREFIX, sendBlockedByAdmins } from '../src/features/chat/r1116Model'
import { readableMediaName, extFor, extOf, mediaClassOf, stamp } from '../src/features/files/readableName'
import { messageTooLong } from '../src/features/chat/messageLimit'
import { mergeByTime } from '../src/features/groups/groupModel'
import { rChatStrings } from '../src/core/i18n/extra/r1116Chat'
import type { CallView } from '../src/modules/types'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ---- 6: edit only within 15 minutes, own text messages only
{
  const sent = Date.parse('2026-11-16T10:00:00Z')
  const m = { fromMe: true, sentAt: new Date(sent).toISOString(), state: 'sent', body: { text: 'hello' } }
  assert.strictEqual(EDIT_WINDOW_MS, 15 * 60_000)
  assert.strictEqual(canEditMessage(m, sent + 60_000), true)
  assert.strictEqual(canEditMessage(m, sent + EDIT_WINDOW_MS), true)
  assert.strictEqual(canEditMessage(m, sent + EDIT_WINDOW_MS + 1), false)
  assert.strictEqual(canEditMessage({ ...m, fromMe: false }, sent), false)
  assert.strictEqual(canEditMessage({ ...m, deleted: true }, sent), false)
  assert.strictEqual(canEditMessage({ ...m, state: 'sending' }, sent), false)
  assert.strictEqual(canEditMessage({ ...m, body: { text: 'q', kind: 'poll' } }, sent), false)
  assert.strictEqual(canEditMessage({ ...m, body: { text: '👍', sticker: true } }, sent), false)
  assert.strictEqual(canEditMessage({ ...m, body: {} }, sent), false)
  assert.strictEqual(canEditMessage({ ...m, sentAt: 'nonsense' }, sent), false)
}
ok('edit offered for own text messages up to 15 minutes, never after, never for others/polls/stickers')

// ---- 5: the size check runs before sending; a reply only carries a short quote
{
  assert.strictEqual(messageTooLong('a'.repeat(46_000)), false)
  assert.strictEqual(messageTooLong('a'.repeat(46_001)), true)
  assert.strictEqual(messageTooLong('అ'.repeat(16_000)), true) // 3 bytes a letter
  const long = 'x'.repeat(40_000)
  const q = quoteSnippet(long)
  assert.strictEqual([...q].length, QUOTE_MAX)
  assert.ok(q.endsWith('…'))
  assert.strictEqual(quoteSnippet('short'), 'short')
  assert.strictEqual([...quoteSnippet('😀'.repeat(400))].length, QUOTE_MAX) // never splits an emoji
}
ok('over-long text is caught before sending; reply quotes are capped at 300 characters')

// ---- 49: floating ↓ button and its badge
{
  assert.strictEqual(showJumpButton(0), false)
  assert.strictEqual(showJumpButton(100), false)
  assert.strictEqual(showJumpButton(500), true)
  assert.strictEqual(showJumpButton(NaN), false)
  const msgs = [
    { id: 'a', fromMe: false, body: {} }, { id: 'b', fromMe: true, body: {} },
    { id: 'c', fromMe: false, body: {} }, { id: 'd', fromMe: false, body: { kind: 'system' } }, { id: 'e', fromMe: false, deleted: true, body: {} }
  ]
  assert.strictEqual(unreadSince(msgs, new Set(['a', 'b'])), 1)
  assert.strictEqual(unreadSince(msgs, new Set(['a', 'b', 'c'])), 0)
  assert.strictEqual(badgeText(7), '7'); assert.strictEqual(badgeText(150), '99+')
}
ok('jump button shows when scrolled up; badge counts only new incoming messages')

// ---- 68: who reacted, "You" first
{
  const r = { u1: '❤️', me: '😂', u2: '❤️', u3: '👍' }
  const rows = reactionRows(r, 'me')
  assert.deepStrictEqual(rows[0], { userId: 'me', emoji: '😂', mine: true })
  assert.deepStrictEqual(rows.slice(1).map((x) => x.emoji), ['❤️', '❤️', '👍'])
  assert.deepStrictEqual(reactionTabs(r)[0], { emoji: '❤️', count: 2 })
  assert.strictEqual(reactionTabs(r).length, 3)
  assert.deepStrictEqual(reactionRows(undefined, 'me'), [])
}
ok('reaction sheet lists everyone with their emoji, yours first, tabs by count')

// ---- 76: call cards from the call history, merged by time
{
  const base = { screenShare: false, alertedAt: null } as const
  const call = (o: Partial<CallView>): CallView => ({ id: 'x', callerId: 'me', calleeId: 'p', media: 'AUDIO', state: 'ENDED', endReason: 'HANGUP', createdAt: '2026-11-16T10:00:00Z', acceptedAt: null, connectedAt: null, endedAt: '2026-11-16T10:01:00Z', outgoing: true, ...base, ...o } as CallView)
  const calls: CallView[] = [
    call({ id: 'c3', createdAt: '2026-11-16T12:00:00Z', callerId: 'p', calleeId: 'me', outgoing: false, endReason: 'TIMEOUT', endedAt: '2026-11-16T12:00:30Z', media: 'VIDEO' }),
    call({ id: 'c2', createdAt: '2026-11-16T11:00:00Z', callerId: 'p', calleeId: 'me', outgoing: false, connectedAt: '2026-11-16T11:00:05Z', endedAt: '2026-11-16T11:03:29Z' }),
    call({ id: 'c1', connectedAt: '2026-11-16T10:00:10Z', endedAt: '2026-11-16T10:00:52Z' }),
    call({ id: 'c0', createdAt: '2026-11-16T09:00:00Z', endReason: 'CANCELLED' }),
    call({ id: 'live', state: 'ACTIVE', endedAt: null }),
    call({ id: 'other', calleeId: 'q' })
  ]
  const cards = callCardsFor(calls, 'p', 'me')
  assert.deepStrictEqual(cards.map((c) => c.id), ['c0', 'c1', 'c2', 'c3'])
  assert.deepStrictEqual(cards.map((c) => c.direction), ['noAnswer', 'outgoing', 'incoming', 'missed'])
  assert.strictEqual(cards[1].durationMs, 42_000)
  assert.strictEqual(callDurationLabel(cards[1].durationMs), '0:42')
  assert.strictEqual(callDurationLabel(cards[2].durationMs), '3:24')
  assert.strictEqual(callDurationLabel(3_729_000), '1:02:09')
  assert.strictEqual(cards[3].media, 'VIDEO'); assert.strictEqual(cards[3].durationMs, 0)
  assert.deepStrictEqual(callCardsFor(undefined, 'p', 'me'), [])
  // merged between the messages by time, existing rows keep their order
  const msgs = [{ id: 'm1', sentAt: '2026-11-16T09:30:00Z' }, { id: 'm2', sentAt: '2026-11-16T11:30:00Z' }]
  const lines = cards.map((c) => ({ id: CALL_CARD_PREFIX + c.id, sentAt: c.at }))
  assert.deepStrictEqual(mergeByTime(msgs, lines).map((x) => x.id), ['call:c0', 'm1', 'call:c1', 'call:c2', 'm2', 'call:c3'])
  assert.ok(isCallCardId('call:c1')); assert.ok(!isCallCardId('m1'))
}
ok('ended calls become incoming / outgoing / missed / no-answer cards with duration, in time order')

// ---- 95/96/97: readable file names with the right extension
{
  const d = new Date(2026, 10, 16, 15, 43, 1)
  assert.strictEqual(stamp(d), '20261116_154301')
  assert.strictEqual(readableMediaName('image/jpeg', 'photo_1731.jpg', d), 'ExiWave_IMG_20261116_154301.jpg')
  assert.strictEqual(readableMediaName('image/png', undefined, d), 'ExiWave_IMG_20261116_154301.png')
  assert.strictEqual(readableMediaName(undefined, 'IMG_1234.HEIC', d), 'ExiWave_IMG_20261116_154301.heic')
  assert.strictEqual(readableMediaName('image/jpeg', null, d, 2), 'ExiWave_IMG_20261116_154301_3.jpg')
  assert.strictEqual(readableMediaName('video/mp4', 'video_1.mp4', d), 'ExiWave_VID_20261116_154301.mp4')
  assert.strictEqual(readableMediaName('audio/mp4', 'voice_99.m4a', d), 'ExiWave_PTT_20261116_154301.m4a')
  assert.strictEqual(readableMediaName('audio/mpeg', 'song.mp3', d), 'ExiWave_AUD_20261116_154301.mp3')
  assert.strictEqual(readableMediaName('application/pdf', 'Invoice March.pdf', d), 'Invoice March.pdf')
  assert.strictEqual(readableMediaName('application/pdf', 'Invoice', d), 'Invoice.pdf')
  assert.strictEqual(readableMediaName('text/plain', 'message_2026-11-16.txt', d), 'ExiWave_DOC_20261116_154301.txt')
  assert.strictEqual(readableMediaName('application/octet-stream', 'a/b:c.zip', d), 'a_b_c.zip')
  assert.strictEqual(extFor('image/jpeg; q=1'), 'jpg'); assert.strictEqual(extFor('image/x-unknown'), 'jpg'); assert.strictEqual(extFor('', 'x'), 'bin')
  assert.strictEqual(extOf('.hidden'), ''); assert.strictEqual(extOf('a.'), '')
  assert.strictEqual(mediaClassOf('image/gif'), 'IMG')
}
ok('saved / shared media get names like ExiWave_IMG_20261116_154301.jpg with the right extension')

// ---- 105: admin-only messaging
{
  assert.strictEqual(sendBlockedByAdmins({ onlyAdminsPost: true, myRole: 'MEMBER' }), true)
  assert.strictEqual(sendBlockedByAdmins({ onlyAdminsPost: true, myRole: 'ADMIN' }), false)
  assert.strictEqual(sendBlockedByAdmins({ onlyAdminsPost: true, myRole: 'OWNER' }), false)
  assert.strictEqual(sendBlockedByAdmins({ onlyAdminsPost: false, myRole: 'MEMBER' }), false)
  assert.strictEqual(sendBlockedByAdmins(undefined), false) // not loaded yet: keep the box (the server still enforces)
}
ok('only plain members of an admin-only group lose the message box')

// ---- strings: every language has every key
{
  const keys = Object.keys(rChatStrings.en).sort()
  for (const lang of ['te', 'ta', 'hi'] as const) {
    assert.deepStrictEqual(Object.keys(rChatStrings[lang]).sort(), keys, lang)
    for (const k of keys) assert.ok(rChatStrings[lang][k as keyof typeof rChatStrings.en].trim(), `${lang} ${k}`)
  }
  assert.ok(keys.every((k) => k.startsWith('rchat.')))
}
ok('r1116 chat strings complete in en / te / ta / hi')

console.log(`r1116 chat: ${n} checks passed`)

import './setup'
import assert from 'node:assert'
import { createHash } from 'node:crypto'
import * as T from '../src/features/security/twoStepModel'
import * as C from '../src/features/chat/r1123Model'
import * as E from '../src/features/editor/editModel'
import * as B from '../src/features/reminders/birthdayModel'
import * as R from '../src/features/reminders/ringReadiness'
import * as MM from '../src/features/moreMenu/moreMenu'
import * as SR from '../src/features/status/statusMediaRules'
import * as L from '../src/features/games/ludo/r1123Ludo'
import * as N from '../src/features/contacts/contactNotifyModel'
import * as PS from '../src/features/contacts/phoneSyncModel'
import * as PK from '../src/features/contacts/pickerModel'
import * as CI from '../src/features/contacts/contactInfoModel'
import * as SC from '../src/features/status/statusComposeModel'
import * as V from '../src/core/version/versionLabel'
import { r23MStrings } from '../src/core/i18n/extra/r1123Misc'

/**
 * Tests written from the Stryker run of 26 Nov 2026 on the 23 Nov round: each block pins behaviour that a
 * surviving mutant showed was unchecked. Grouped by source file.
 */
let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }
const DAY = 24 * 60 * 60_000
const NOW = Date.parse('2026-11-26T10:00:00Z')
const sha: T.Sha256Hex = async (s) => createHash('sha256').update(s).digest('hex')

async function twoStep() {
  // constants are what the screens promise
  assert.deepStrictEqual(T.COOLDOWNS_MS, [30_000, 60_000, 300_000, 900_000, 1_800_000])
  assert.strictEqual(T.RECHECK_INTERVAL_MS, 7 * DAY)
  assert.deepStrictEqual(T.setupStart(), { step: 'create', first: '', error: null, mismatches: 0 })
  ok('two-step: waits are 30 s, 1 min, 5 min, 15 min, 30 min; check every 7 days')

  // clock moved back by more than a day → start again from now; within a day → kept
  const r = { ...T.emptyRecord(), lastOkAt: NOW + DAY + 1, enabled: true }
  assert.strictEqual(T.normaliseRecord(r, NOW).lastOkAt, NOW)
  const near = { ...r, lastOkAt: NOW + DAY }
  assert.strictEqual(T.normaliseRecord(near, NOW), near)
  const past = { ...r, lastOkAt: NOW - 3 * DAY }
  assert.strictEqual(T.normaliseRecord(past, NOW), past)
  assert.strictEqual(T.normaliseRecord({ ...r, lastOkAt: NaN }, NOW).lastOkAt, NOW)
  assert.strictEqual(T.normaliseRecord({ ...r, lastOkAt: null }, NOW).lastOkAt, NOW)
  ok('two-step: a future check time (clock moved back > 1 day) restarts the 7 days; normal times are kept')

  // due exactly at 7 days, never when off or never checked
  const rec = { ...T.emptyRecord(), lastOkAt: NOW - 7 * DAY, enabled: true }
  assert.strictEqual(T.recheckDue(rec, true, NOW), true)
  assert.strictEqual(T.recheckDue(rec, true, NOW - 1), false)
  assert.strictEqual(T.recheckDue(rec, false, NOW), false)
  assert.strictEqual(T.recheckDue({ ...rec, lastOkAt: null }, true, NOW + 100 * DAY), false)
  assert.strictEqual(T.nextCheckAt(rec, true), NOW)
  assert.strictEqual(T.nextCheckAt(rec, false), null)
  assert.strictEqual(T.nextCheckAt({ ...rec, lastOkAt: null }, true), null)
  ok('two-step: due at exactly 7 days; never when two-step is off or no check time')

  // cooldowns: 4 free tries, then the list, last one repeats
  assert.deepStrictEqual([0, 1, 4, 5, 6, 7, 8, 9, 20].map(T.cooldownFor), [0, 0, 0, 30_000, 60_000, 300_000, 900_000, 1_800_000, 1_800_000])
  let w = { ...rec }
  for (let i = 0; i < 4; i++) w = T.afterWrongPin(w, NOW)
  assert.strictEqual(w.lockedUntil, 0)
  assert.strictEqual(T.attemptsLeft(w), 0)
  w = T.afterWrongPin(w, NOW)
  assert.strictEqual(w.lockedUntil, NOW + 30_000)
  assert.strictEqual(T.cooldownLeft(w, NOW + 10_000), 20_000)
  assert.strictEqual(T.cooldownLeft(w, NOW + 40_000), 0)
  assert.strictEqual(T.attemptsLeft({ ...w, failures: 9 }), 0)
  assert.strictEqual(T.attemptsLeft({ ...w, failures: 1 }), 3)
  const good = T.afterCorrectPin({ ...w, enabled: false }, NOW + 50_000)
  assert.deepStrictEqual(good, { lastOkAt: NOW + 50_000, failures: 0, lockedUntil: 0, enabled: true })
  ok('two-step: 5th wrong PIN waits 30 s; countdown; correct PIN clears everything and marks two-step on')

  // stored record from disk: anything odd falls back to safe defaults
  assert.deepStrictEqual(T.parseRecord(null), T.emptyRecord())
  assert.deepStrictEqual(T.parseRecord('x'), T.emptyRecord())
  assert.deepStrictEqual(T.parseRecord({ lastOkAt: 'yesterday', failures: -2, lockedUntil: -5, enabled: 'yes' }), T.emptyRecord())
  assert.deepStrictEqual(T.parseRecord({ lastOkAt: Infinity, failures: '3', lockedUntil: '9' }), T.emptyRecord())
  assert.deepStrictEqual(T.parseRecord({ lastOkAt: NOW, failures: 2.7, lockedUntil: NOW + 5, enabled: true }), { lastOkAt: NOW, failures: 2, lockedUntil: NOW + 5, enabled: true })
  assert.strictEqual(T.parseRecord({ failures: 0 }).failures, 0)
  ok('two-step: damaged saved data can never lock someone out or skip the check')

  // local hash: lowercase hex, case-insensitive compare, wrong length never matches, invalid PIN never checked
  const stored = await T.makeStoredPin('u1', '123456', 'salt', async (s) => (await sha(s)).toUpperCase())
  assert.strictEqual(stored.hash, stored.hash.toLowerCase())
  assert.strictEqual(stored.hash.length, 64)
  assert.strictEqual(await T.checkStoredPin('u1', '123456', stored, sha), true)
  assert.strictEqual(await T.checkStoredPin('u1', '123456', { ...stored, hash: stored.hash.toUpperCase() }, sha), true)
  assert.strictEqual(await T.checkStoredPin('u1', '123457', stored, sha), false)
  assert.strictEqual(await T.checkStoredPin('u2', '123456', stored, sha), false)
  assert.strictEqual(await T.checkStoredPin('u1', '123456', { ...stored, hash: stored.hash.slice(0, 63) }, sha), false)
  assert.strictEqual(await T.checkStoredPin('u1', '123456', { ...stored, hash: stored.hash + '0' }, sha), false)
  assert.strictEqual(await T.checkStoredPin('u1', '123456', null, sha), false)
  // an invalid PIN is refused without hashing, even if the stored hash was (wrongly) made from it
  let hashed = 0
  const counting: T.Sha256Hex = async (s) => { hashed++; return sha(s) }
  const weird = await T.makeStoredPin('u1', '12', 'salt', sha)
  assert.strictEqual(await T.checkStoredPin('u1', '12', weird, counting), false)
  assert.strictEqual(hashed, 0)
  ok('two-step: offline PIN check — exact hash only, any length mismatch fails, short PINs refused')

  assert.strictEqual(T.parseStoredPin(null), null)
  assert.strictEqual(T.parseStoredPin(''), null)
  assert.strictEqual(T.parseStoredPin('{bad'), null)
  assert.strictEqual(T.parseStoredPin('null'), null)
  assert.strictEqual(T.parseStoredPin(JSON.stringify({ v: 2, salt: 's', hash: 'h' })), null)
  assert.strictEqual(T.parseStoredPin(JSON.stringify({ v: 1, salt: 1, hash: 'h' })), null)
  assert.strictEqual(T.parseStoredPin(JSON.stringify({ v: 1, salt: 's', hash: 1 })), null)
  assert.deepStrictEqual(T.parseStoredPin(JSON.stringify({ v: 1, salt: 's', hash: 'h', extra: 1 })), { v: 1, salt: 's', hash: 'h' })
  ok('two-step: stored PIN must be version 1 with text salt and hash')
}


function chat() {
  const H = 3600, D = 24 * H
  assert.deepStrictEqual([undefined, 0, -5, D, 7 * D, 30 * D, 90 * D, 2 * D, 5 * H].map(C.timerKey),
    ['rc23.t.off', 'rc23.t.off', 'rc23.t.off', 'rc23.t.24h', 'rc23.t.7d', 'rc23.t.30d', 'rc23.t.90d', null, null])
  assert.deepStrictEqual(C.timerFallback(2 * D), { key: 'rc23.t.days', n: 2 })
  assert.deepStrictEqual(C.timerFallback(5 * H), { key: 'rc23.t.hours', n: 5 })
  assert.deepStrictEqual(C.timerFallback(60), { key: 'rc23.t.hours', n: 1 })
  const tr = (k: string) => ({ 'rc23.t.days': '{n} days', 'rc23.t.hours': '{n} hours', 'rc23.t.7d': '7 days' } as Record<string, string>)[k] ?? k
  assert.strictEqual(C.timerText(7 * D, tr as never), '7 days')
  assert.strictEqual(C.timerText(3 * D, tr as never), '3 days')
  assert.strictEqual(C.timerText(2 * H, tr as never), '2 hours')
  assert.deepStrictEqual(C.TIMER_CHOICES, [D, 7 * D, 30 * D, 0])
  ok('chat: timer labels for 24 h / 7 d / 30 d / 90 d / Off and readable fallbacks')

  assert.strictEqual(C.timerEvent(undefined, 0), null)
  assert.strictEqual(C.timerEvent(-1, 0), null)
  assert.strictEqual(C.timerEvent(0, -3), null)
  assert.strictEqual(C.timerEvent(D, D), null)
  assert.strictEqual(C.timerEvent(undefined, D), 'on')
  assert.strictEqual(C.timerEvent(-5, D), 'on')
  assert.strictEqual(C.timerEvent(D, 7 * D), 'changed')
  assert.strictEqual(C.timerEvent(D, 0), 'off')
  assert.strictEqual(C.timerEvent(D, -1), 'off')
  assert.deepStrictEqual([C.timerLineKey('on', true), C.timerLineKey('on', false), C.timerLineKey('changed', true), C.timerLineKey('changed', false), C.timerLineKey('off', true), C.timerLineKey('off', false)],
    ['rc23.line.youOn', 'rc23.line.nameOn', 'rc23.line.youChanged', 'rc23.line.nameChanged', 'rc23.line.youOff', 'rc23.line.nameOff'])
  assert.deepStrictEqual([C.timerPreviewKey('on'), C.timerPreviewKey('changed'), C.timerPreviewKey('off')], ['rc23.preview.on', 'rc23.preview.changed', 'rc23.preview.off'])
  ok('chat: on / changed / off lines for "You" and the other person')

  assert.deepStrictEqual(C.timerSystem('u1', 7 * D, D), { type: 'timer', on: true, by: 'u1', ttl: D, prev: 7 * D })
  assert.deepStrictEqual(C.timerSystem('u1', undefined, -4), { type: 'timer', on: false, by: 'u1', ttl: 0, prev: 0 })
  assert.deepStrictEqual(C.timerSystem('u1', -9, 0), { type: 'timer', on: false, by: 'u1', ttl: 0, prev: 0 })
  assert.strictEqual(C.isTimerSystem(C.timerSystem('u', 0, D)), true)
  for (const bad of [null, undefined, 'timer', 5, {}, { type: 'timer' }, { type: 'timer', ttl: '5' }, { type: 'chatprivacy', ttl: 5 }]) assert.strictEqual(C.isTimerSystem(bad), false, JSON.stringify(bad))
  assert.strictEqual(C.fillLine('{name} set it to {time}.', { name: 'Neetha', time: '7 days' }), 'Neetha set it to 7 days.')
  assert.strictEqual(C.fillLine('{name} set it to {time}.', {}), ' set it to .')
  ok('chat: the timer system line is only recognised when it really is one; names/times filled in')

  assert.deepStrictEqual(['Report.pdf', ' notes.DOCX ', 'a.tar.gz', '.bashrc', 'noext', 'trail.', 'x.too-long-ext', 'x.verylongext', undefined].map(C.fileExt),
    ['PDF', 'DOCX', 'GZ', '', '', '', '', '', ''])
  const kind = (b: C.ReplyBodyLike) => C.replyKindOf(b)
  assert.strictEqual(kind({ text: 'hi' }), 'text')
  assert.strictEqual(kind({ transferId: 't' }), 'file')
  assert.strictEqual(kind({ fileName: 'x.pdf' }), 'pdf')
  assert.strictEqual(kind({ mimeType: 'application/pdf', transferId: 't' }), 'pdf')
  assert.strictEqual(kind({ mimeType: 'image/png', transferId: 't', sticker: true }), 'sticker')
  assert.strictEqual(kind({ mimeType: 'VIDEO/MP4', transferId: 't' }), 'video')
  assert.strictEqual(kind({ mimeType: 'video/mp4', transferId: 't', videoNote: true }), 'videonote')
  assert.strictEqual(kind({ mimeType: 'image/gif', transferId: 't' }), 'gif')
  assert.strictEqual(kind({ mimeType: 'image/jpeg', transferId: 't' }), 'photo')
  assert.strictEqual(kind({ mimeType: 'audio/aac', transferId: 't', waveform: [1, 2] }), 'voice')
  assert.strictEqual(kind({ mimeType: 'audio/aac', transferId: 't', fileName: 'VOICE_123.m4a' }), 'voice')
  assert.strictEqual(kind({ mimeType: 'audio/aac', transferId: 't', fileName: 'my_voice_note.m4a' }), 'audio')
  assert.strictEqual(kind({ mimeType: 'audio/mpeg', transferId: 't', fileName: 'song.mp3', waveform: [] }), 'audio')
  for (const [m, f, k] of [
    ['application/msword', 'x', 'doc'], ['application/rtf', 'x', 'doc'], ['text/plain', 'x', 'doc'], ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'x', 'doc'],
    ['', 'a.odt', 'doc'], ['', 'a.pages', 'doc'], ['', 'a.txt', 'doc'], ['', 'a.rtf', 'doc'], ['', 'a.doc', 'doc'],
    ['application/vnd.ms-excel', 'x', 'sheet'], ['text/csv', 'x', 'sheet'], ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'x', 'sheet'],
    ['', 'a.xls', 'sheet'], ['', 'a.ods', 'sheet'], ['', 'a.numbers', 'sheet'], ['', 'a.csv', 'sheet'],
    ['application/vnd.ms-powerpoint', 'x', 'slides'], ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'x', 'slides'],
    ['', 'a.ppt', 'slides'], ['', 'a.odp', 'slides'], ['', 'a.key', 'slides'],
    ['application/zip', 'x', 'zip'], ['application/x-compressed', 'x', 'zip'], ['application/x-tar', 'x', 'zip'], ['application/x-7z-compressed', 'x', 'zip'], ['application/x-rar', 'x', 'zip'],
    ['', 'a.rar', 'zip'], ['', 'a.7z', 'zip'], ['', 'a.tar', 'zip'], ['', 'a.tgz', 'zip'], ['', 'a.bz2', 'zip'], ['', 'a.xz', 'zip'],
    ['application/octet-stream', 'a.bin', 'file']
  ] as const) assert.strictEqual(kind({ transferId: 't', mimeType: m || undefined, fileName: f }), k, `${m} ${f}`)
  ok('chat: every reply kind is recognised from its type or file extension')

  const icons: Record<string, string> = { photo: 'image', gif: 'images', video: 'videocam', videonote: 'radio-button-on', voice: 'mic', audio: 'musical-notes', sticker: 'happy', pdf: 'document-text', doc: 'document', sheet: 'grid', slides: 'easel', zip: 'file-tray-stacked', file: 'document-attach', text: 'chatbubble' }
  for (const [k, ic] of Object.entries(icons)) assert.strictEqual(C.replyIcon(k as C.ReplyKind), ic, k)
  const tints: Record<string, string> = { pdf: '#E5484D', doc: '#2F6FEB', sheet: '#1F9D55', slides: '#E8590C', zip: '#8E6C3A', file: '#6B7280', photo: '#6B7280' }
  for (const [k, c] of Object.entries(tints)) assert.strictEqual(C.fileTint(k as C.ReplyKind), c, k)
  assert.deepStrictEqual((['photo', 'gif', 'sticker', 'video', 'videonote', 'voice', 'audio', 'pdf', 'file', 'text'] as C.ReplyKind[]).map(C.hasThumb), [true, true, true, true, true, false, false, false, false, false])
  const labels: Record<string, string | null> = { photo: 'rc23.reply.photo', gif: 'rc23.reply.gif', video: 'rc23.reply.video', videonote: 'rc23.reply.videonote', voice: 'rc23.reply.voice', audio: 'rc23.reply.audio', sticker: 'rc23.reply.sticker', pdf: null, doc: null, zip: null, file: null }
  for (const [k, l] of Object.entries(labels)) assert.strictEqual(C.replyLabelKey(k as C.ReplyKind), l, k)
  ok('chat: icons, file colours, thumbnails and labels per kind')

  const id = (k: string) => k
  const v = C.replyPreview({ mimeType: 'video/mp4', transferId: 't', durationMs: 65_000, text: '  beach  ' }, id as never, 'fb')
  assert.deepStrictEqual(v, { kind: 'video', label: 'rc23.reply.video', icon: 'videocam', isFile: false, durationMs: 65_000, caption: 'beach' })
  const f = C.replyPreview({ mimeType: 'application/pdf', transferId: 't', fileName: ' Report.pdf ', text: 'see', durationMs: 5 }, id as never, 'fb')
  assert.deepStrictEqual(f, { kind: 'pdf', label: 'Report.pdf', icon: 'document-text', isFile: true, ext: 'PDF' })
  assert.strictEqual(C.replyPreview({ transferId: 't', fileName: '   ' }, id as never, 'fb').label, 'rc23.reply.file')
  assert.strictEqual(C.replyPreview({ transferId: 't', fileName: 'noext' }, id as never, 'fb').ext, undefined)
  assert.deepStrictEqual(C.replyPreview({ text: 'hello' }, id as never, 'hello'), { kind: 'text', label: 'hello', icon: 'chatbubble', isFile: false })
  assert.strictEqual(C.replyPreview({ mimeType: 'image/png', transferId: 't', durationMs: 9 }, id as never, '').durationMs, undefined)
  assert.strictEqual(C.replyPreview({ mimeType: 'audio/aac', transferId: 't', durationMs: 9 }, id as never, '').durationMs, 9)
  assert.strictEqual(C.replyPreview({ mimeType: 'image/png', transferId: 't', text: '   ' }, id as never, '').caption, undefined)
  assert.deepStrictEqual([0, 999, 1500, 59_400, 60_000, 65_000, 600_000, -5].map(C.shortDuration), ['0:00', '0:01', '0:02', '0:59', '1:00', '1:05', '10:00', '0:00'])
  assert.strictEqual(C.replyQuoteText({ kind: 'photo', label: 'Photo', icon: '', isFile: false }), '📷 Photo')
  assert.strictEqual(C.replyQuoteText({ kind: 'video', label: 'Video', icon: '', isFile: false, caption: 'beach' }), '🎥 Video · beach')
  assert.strictEqual(C.replyQuoteText({ kind: 'pdf', label: 'Report.pdf', icon: '', isFile: true }), '📄 Report.pdf')
  assert.strictEqual(C.replyQuoteText({ kind: 'text', label: 'just text', icon: '', isFile: false }), 'just text')
  ok('chat: reply bar — label, duration only for timed media, caption only for media, file name + extension for files')

  assert.strictEqual(C.statusIdOfReply('status:abc'), 'abc')
  assert.strictEqual(C.statusIdOfReply('status: abc '), 'abc')
  assert.strictEqual(C.statusIdOfReply('status:'), null)
  assert.strictEqual(C.statusIdOfReply('status:   '), null)
  assert.strictEqual(C.statusIdOfReply('msg:abc'), null)
  assert.strictEqual(C.statusIdOfReply(undefined), null)
  assert.strictEqual(C.statusAuthorParam(true, 'peer'), 'peer')
  assert.strictEqual(C.statusAuthorParam(false, 'peer'), 'me')
  assert.strictEqual(C.statusQuoteDetail('Status · Beach day '), 'Beach day')
  assert.strictEqual(C.statusQuoteDetail('  Beach  '), 'Beach')
  assert.strictEqual(C.statusQuoteDetail(undefined), '')
  ok('chat: status replies open the right status (theirs or mine)')

  const sent = '2026-11-26T10:00:00Z'
  const b = C.messageInfoBuckets({
    me: { state: 'read', at: '2026-11-26T10:00:05Z' },
    a: { state: 'read', at: '2026-11-26T10:01:00Z' },
    b: { state: 'read', at: '2026-11-26T10:05:00Z' },
    c: { state: 'delivered', at: '2026-11-26T10:00:30Z' },
    d: { state: 'delivered', at: '2026-11-26T10:02:00Z' }
  }, [{ userId: 'me' }, { userId: 'a' }, { userId: 'c' }, { userId: 'e', joinedAt: '2026-11-26T09:00:00Z' }, { userId: 'f', joinedAt: '2026-11-26T11:00:00Z' }, { userId: 'g', joinedAt: 'bad' }, { userId: 'h', joinedAt: sent }], 'me', sent)
  assert.deepStrictEqual(b.readBy.map((x) => x.userId), ['b', 'a'])            // newest first, never me
  assert.deepStrictEqual(b.deliveredTo.map((x) => x.userId), ['d', 'c'])
  assert.deepStrictEqual(b.notDelivered, ['e', 'g', 'h'])                      // f joined after the message
  const none = C.messageInfoBuckets(undefined, undefined, null, 'bad')
  assert.deepStrictEqual(none, { readBy: [], deliveredTo: [], notDelivered: [] })
  assert.deepStrictEqual(C.messageInfoBuckets({}, [{ userId: 'x', joinedAt: '2026-11-27T00:00:00Z' }], null, 'bad').notDelivered, ['x'])
  ok('chat: Message info — Read by / Delivered to newest first, Not delivered only for members at send time')

  assert.deepStrictEqual(['SELECTED_ONLY', 'CONTACTS_ONLY', 'NOBODY', 'NOT_NOW', 'YOU_BLOCKED', 'UNAVAILABLE', undefined, null].map(C.denialKey),
    ['rc23.deny.selected', 'rc23.deny.contacts', 'rc23.deny.nobody', 'rc23.deny.notNow', 'rc23.deny.youBlocked', 'rc23.deny.generic', 'rc23.deny.generic', 'rc23.deny.generic'])
  assert.strictEqual(C.privacyRefusal({ kind: 'COMMUNICATION_NOT_ALLOWED', details: { reason: 'SELECTED_ONLY' } }), 'SELECTED_ONLY')
  assert.strictEqual(C.privacyRefusal({ code: 'COMMUNICATION_NOT_ALLOWED' }), '')
  assert.strictEqual(C.privacyRefusal({ kind: 'NETWORK', details: { reason: 'X' } }), null)
  assert.strictEqual(C.privacyRefusal(null), null)
  assert.strictEqual(C.privacyRefusal('COMMUNICATION_NOT_ALLOWED'), null)
  ok('chat: privacy refusals map to the right explanation; other errors are not refusals')

  for (const t of ['@All hi', 'hi @all', 'note @everyone', '@ALL']) assert.strictEqual(C.mentionsAll(t), true, t)
  for (const t of ['email@all.com', '@allison hi', 'hi @all_team', 'all', '@everyone2', 'x@everyone']) assert.strictEqual(C.mentionsAll(t), false, t)
  assert.deepStrictEqual(['', 'a', 'AL', 'all', 'e', 'every', 'alls', 'b'].map(C.allMatches), [true, true, true, true, true, true, false, false])
  assert.deepStrictEqual(C.highlightNames(['Swetha', ''], ['u2', 'u3'], (x) => (x === 'u2' ? 'Neetha' : x === 'u3' ? 'Swetha' : ''), true), ['Swetha', 'Neetha', 'All', 'all', 'everyone'])
  assert.deepStrictEqual(C.highlightNames(undefined, undefined, () => '', false), [])
  assert.strictEqual(C.mentionOf({ mentions: ['me'] , mentionAll: true }, 'me'), 'me')
  assert.strictEqual(C.mentionOf({ mentions: ['x'], mentionAll: true }, 'me'), 'all')
  assert.strictEqual(C.mentionOf({ mentions: ['me'] }, null), null)
  assert.strictEqual(C.mentionOf({}, 'me'), null)
  assert.deepStrictEqual(C.mentionWire(undefined), {})
  assert.deepStrictEqual(C.mentionWire({ mentions: [], mentionAll: false }), {})
  assert.deepStrictEqual(C.mentionWire({ mentions: ['a', 'a', 'b'], mentionAll: true }), { mentions: ['a', 'b'], mentionAll: true })
  assert.strictEqual(C.mentionWire({ mentions: Array.from({ length: 300 }, (_, i) => 'u' + i) }).mentions!.length, 256)
  assert.strictEqual(C.backAction(true), 'pop')
  assert.strictEqual(C.backAction(false), 'system')
  ok('chat: @All only as a word; mention push ids deduplicated and capped; back pops when possible')
}

function editor() {
  // BUG FIXED 26 Nov: crop box could hang over the photo's edge; a shaped crop must keep its shape
  let seed = 7
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
  const handles: E.CropHandle[] = ['tl', 'tr', 'bl', 'br', 'move']
  const aspects = [null, 1, 4 / 5, 3 / 4, 9 / 16, 16 / 9]
  for (let trial = 0; trial < 3000; trial++) {
    const W = [1080, 1920, 4000, 300, 3000][trial % 5], H = [1920, 1080, 3000, 4000, 200][(trial >> 3) % 5]
    const a = aspects[trial % aspects.length]
    let c = a ? E.cropForAspect(a, W, H) : E.FULL_CROP
    for (let st = 0; st < 25; st++) {
      c = E.dragCrop(c, handles[Math.floor(rnd() * 5)], (rnd() - 0.5) * 0.6, (rnd() - 0.5) * 0.6, a, W, H)
      assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.w <= 1.0002 && c.y + c.h <= 1.0002 && c.w > 0 && c.h > 0, JSON.stringify({ W, H, a, c }))
      if (a) assert.ok(Math.abs((c.w * W) / (c.h * H) - a) / a < 0.02, JSON.stringify({ W, H, a, c }))
    }
  }
  // the exact case found: pulling the top-left corner into the bottom edge on a 4:5 crop
  const edge = E.dragCrop({ x: 0.7466, y: 0.844, w: 0.08, h: 0.1563 }, 'tl', 0.2, 0.2, 0.8, 3000, 1920)
  assert.ok(edge.y + edge.h <= 1.0001 && edge.x + edge.w <= 1.0001, JSON.stringify(edge))
  ok('editor: 75,000 random crop drags stay inside the photo and keep the chosen shape (bug fixed)')

  // BUG FIXED 26 Nov: trimming a video under 1 s could move the start before 0
  for (let i = 0; i < 3000; i++) {
    const d = [500, 1000, 5000, 30000, 95000][i % 5], max = [null, 30000, 15000][i % 3]
    let t = E.defaultTrim(d, max)
    for (let st = 0; st < 15; st++) {
      const w = (['start', 'end', 'window'] as const)[Math.floor(rnd() * 3)]
      t = E.moveTrim(t, w, (rnd() * 1.4 - 0.2) * d, d, max)
      const len = t.endMs - t.startMs
      assert.ok(t.startMs >= 0 && t.endMs <= d && len >= Math.min(1000, d) && (!max || len <= max), JSON.stringify({ d, max, w, t }))
    }
  }
  assert.deepStrictEqual(E.moveTrim({ startMs: 0, endMs: 500 }, 'start', 300, 500, null), { startMs: 0, endMs: 500 })
  assert.deepStrictEqual(E.moveTrim({ startMs: 0, endMs: 10_000 }, 'start', 4000, 20_000, null), { startMs: 4000, endMs: 10_000 })
  assert.deepStrictEqual(E.moveTrim({ startMs: 0, endMs: 30_000 }, 'start', 9_800, 60_000, 30_000), { startMs: 9_800, endMs: 30_000 })
  assert.deepStrictEqual(E.moveTrim({ startMs: 5_000, endMs: 10_000 }, 'end', 50_000, 60_000, 30_000), { startMs: 20_000, endMs: 50_000 })
  assert.deepStrictEqual(E.moveTrim({ startMs: 5_000, endMs: 10_000 }, 'end', 5_100, 60_000, null), { startMs: 5_000, endMs: 6_000 })
  assert.deepStrictEqual(E.moveTrim({ startMs: 5_000, endMs: 10_000 }, 'window', 58_000, 60_000, null), { startMs: 55_000, endMs: 60_000 })
  assert.deepStrictEqual(E.moveTrim({ startMs: 5_000, endMs: 10_000 }, 'window', -3, 60_000, null), { startMs: 0, endMs: 5_000 })
  ok('editor: 45,000 random trim moves stay inside the video, at least 1 s, at most the limit (bug fixed)')

  // edits / crop
  assert.strictEqual(E.hasEdits(E.EMPTY_EDIT), false)
  assert.strictEqual(E.hasEdits({ ...E.EMPTY_EDIT, rotation: 90 }), true)
  assert.strictEqual(E.hasEdits({ ...E.EMPTY_EDIT, filter: 'mono' }), true)
  assert.strictEqual(E.hasEdits({ ...E.EMPTY_EDIT, crop: { x: 0, y: 0, w: 0.5, h: 1 } }), true)
  assert.strictEqual(E.hasEdits({ ...E.EMPTY_EDIT, overlays: [{ type: 'emoji', id: 'e', text: '😀', size: 0.1, x: 0.5, y: 0.5 }] }), true)
  for (const [c, full] of [[{ x: 0, y: 0, w: 1, h: 1 }, true], [{ x: 0.0009, y: 0.0009, w: 0.9991, h: 0.9991 }, true], [{ x: 0.002, y: 0, w: 1, h: 1 }, false], [{ x: 0, y: 0.002, w: 1, h: 1 }, false], [{ x: 0, y: 0, w: 0.998, h: 1 }, false], [{ x: 0, y: 0, w: 1, h: 0.998 }, false]] as const)
    assert.strictEqual(E.isFullCrop(c), full, JSON.stringify(c))
  // 17 Dec (TC37): Original (the picture's own shape) replaced Free.
  assert.deepStrictEqual(E.CROP_PRESETS, ['original', 'square', '4:5', '3:4', '9:16', '16:9'])
  assert.deepStrictEqual(E.CROP_PRESETS.map((p) => E.presetAspect(p)), [null, 1, 0.8, 0.75, 9 / 16, 16 / 9])
  assert.strictEqual(E.presetAspect('original', 1200, 800), 1.5)
  assert.deepStrictEqual(E.cropForAspect(1, 2000, 1000), { x: 0.25, y: 0, w: 0.5, h: 1 })
  assert.deepStrictEqual(E.cropForAspect(1, 1000, 2000), { x: 0, y: 0.25, w: 1, h: 0.5 })
  assert.deepStrictEqual(E.cropForAspect(2, 2000, 1000), { x: 0, y: 0, w: 1, h: 1 })
  assert.deepStrictEqual(E.dragCrop({ x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, 'move', 0.9, -0.5, null, 1000, 1000), { x: 0.5, y: 0, w: 0.5, h: 0.5 })
  assert.deepStrictEqual(E.dragCrop({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, 'br', 0.1, 0.05, null, 1000, 1000), { x: 0.2, y: 0.2, w: 0.6, h: 0.55 })
  assert.deepStrictEqual(E.dragCrop({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, 'tl', 0.1, 0.05, null, 1000, 1000), { x: 0.3, y: 0.25, w: 0.4, h: 0.45 })
  assert.deepStrictEqual(E.dragCrop({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, 'tr', 0.1, -0.1, null, 1000, 1000), { x: 0.2, y: 0.1, w: 0.6, h: 0.6 })
  assert.deepStrictEqual(E.dragCrop({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, 'bl', -0.1, 0.1, null, 1000, 1000), { x: 0.1, y: 0.2, w: 0.6, h: 0.6 })
  assert.deepStrictEqual(E.dragCrop({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, 'br', -0.9, -0.9, null, 1000, 1000), { x: 0.2, y: 0.2, w: E.MIN_CROP, h: E.MIN_CROP })
  assert.deepStrictEqual(E.dragCrop({ x: 0.2, y: 0.2, w: 0.4, h: 0.4 }, 'br', 0.2, 0.05, 1, 1000, 1000), { x: 0.2, y: 0.2, w: 0.6, h: 0.6 })   // follows the larger move
  assert.deepStrictEqual(E.dragCrop({ x: 0.2, y: 0.2, w: 0.4, h: 0.4 }, 'br', 0.05, 0.2, 1, 1000, 1000), { x: 0.2, y: 0.2, w: 0.6, h: 0.6 })
  ok('editor: crop presets, centred crops, each corner and the move handle')

  // rotation / recrop keep things on the same spot
  assert.deepStrictEqual(E.rotatedSize(400, 300, 90), { w: 300, h: 400 })
  assert.deepStrictEqual(E.rotatedSize(400, 300, 180), { w: 400, h: 300 })
  assert.deepStrictEqual(E.frameSize(400, 300, { rotation: 90, crop: { x: 0, y: 0, w: 0.5, h: 0.5 } }), { w: 150, h: 200 })
  assert.deepStrictEqual(E.frameSize(0, 0, { rotation: 0, crop: E.FULL_CROP }), { w: 1, h: 1 })
  assert.deepStrictEqual([0, 90, 180, 270].map((r) => E.nextRotation(r as E.Rotation)), [90, 180, 270, 0])
  assert.deepStrictEqual(E.rotateCropCW({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }), { x: 0.4, y: 0.1, w: 0.4, h: 0.3 })
  const path: E.Overlay = { type: 'path', id: 'p', color: '#fff', width: 0.01, points: [0.2, 0.3, 0.6, 0.7] }
  const text: E.Overlay = { type: 'text', id: 't', text: 'hi', color: '#fff', size: 0.1, bg: 'none', bgColor: '#000', x: 0.2, y: 0.3 }
  const img: E.Overlay = { type: 'image', id: 'i', uri: 'f', w: 0.2, aspect: 1, x: 0.2, y: 0.3 }
  const rot = E.rotateOverlaysCW([path, text, img], 200, 100)
  assert.deepStrictEqual(rot[0], { ...path, points: [0.7, 0.2, 0.3, 0.6], width: 0.02 })
  assert.deepStrictEqual(rot[1], { ...text, x: 0.7, y: 0.2, size: 0.2 })
  assert.deepStrictEqual(rot[2], { ...img, x: 0.7, y: 0.2, w: 0.4 })
  const half = { x: 0.5, y: 0, w: 0.5, h: 1 }
  const rc = E.recropOverlays([path, text, img], E.FULL_CROP, half)
  assert.deepStrictEqual(rc[0], { ...path, points: [-0.6, 0.3, 0.2, 0.7], width: 0.02 })
  assert.deepStrictEqual(rc[1], { ...text, x: -0.6, y: 0.3, size: 0.2 })
  assert.deepStrictEqual(rc[2], { ...img, x: -0.6, y: 0.3, w: 0.4 })
  const tall = E.recropOverlays([text], E.FULL_CROP, { x: 0, y: 0.5, w: 1, h: 0.5 })
  assert.deepStrictEqual(tall[0], { ...text, x: 0.2, y: -0.4, size: 0.1 })
  const re = E.rotateEdit({ ...E.EMPTY_EDIT, overlays: [text] }, 200, 100)
  assert.strictEqual(re.rotation, 90)
  assert.deepStrictEqual(re.crop, E.FULL_CROP)
  assert.deepStrictEqual(E.recropEdit({ ...E.EMPTY_EDIT, overlays: [text] }, half).overlays[0], rc[1])
  ok('editor: turning and re-cropping keep drawings, text and stickers on the same spot')

  const L = E.previewLayout(400, 200, { rotation: 0, crop: { x: 0.5, y: 0, w: 0.5, h: 1 } }, 300, 300)
  assert.deepStrictEqual(L, { scale: 1.5, frameW: 300, frameH: 300, frameLeft: 0, frameTop: 0, turnedLeft: -300, turnedTop: -0, turnedW: 600, turnedH: 300, mediaLeft: 0, mediaTop: 0, mediaW: 600, mediaH: 300 })
  const L2 = E.previewLayout(400, 200, { rotation: 90, crop: E.FULL_CROP }, 300, 300)
  assert.deepStrictEqual(L2, { scale: 0.75, frameW: 150, frameH: 300, frameLeft: 75, frameTop: 0, turnedLeft: -0, turnedTop: -0, turnedW: 150, turnedH: 300, mediaLeft: -75, mediaTop: 75, mediaW: 300, mediaH: 150 })
  ok('editor: preview places the frame, the turned picture and the media exactly')

  // filters
  assert.deepStrictEqual(E.mulM3([1, 2, 3, 4, 5, 6, 7, 8, 9], [9, 8, 7, 6, 5, 4, 3, 2, 1]), [30, 24, 18, 84, 69, 54, 138, 114, 90])
  assert.deepStrictEqual(E.FILTERS.map((f) => f.id), ['original', 'vivid', 'warm', 'cool', 'mono', 'sepia', 'fade', 'drama', 'noir', 'pop'])
  assert.deepStrictEqual(E.FILTERS.map((f) => [f.contrast, f.brightness]), [[0, 0], [0.08, 0], [0.03, 0.02], [0.03, 0], [0.05, 0], [0, 0], [-0.15, 0.06], [0.25, -0.03], [0.35, -0.04], [0.12, 0.01]])
  const mono = E.applyMatrix20(E.colorMatrix20('mono'), [1, 0, 0])
  assert.ok(Math.abs(mono[0] - mono[1]) < 1e-3 && Math.abs(mono[1] - mono[2]) < 1e-3)
  const warm = E.applyMatrix20(E.colorMatrix20('warm'), [0.5, 0.5, 0.5])
  assert.ok(warm[0] > warm[2])
  const cool = E.applyMatrix20(E.colorMatrix20('cool'), [0.5, 0.5, 0.5])
  assert.ok(cool[2] > cool[0])
  const sep = E.applyMatrix20(E.colorMatrix20('sepia'), [0.5, 0.5, 0.5])
  assert.ok(sep[0] > sep[1] && sep[1] > sep[2])
  assert.deepStrictEqual(E.applyMatrix20(E.colorMatrix20('original'), [0.2, 0.4, 0.6]).map((v) => Math.round(v * 1000) / 1000), [0.2, 0.4, 0.6])
  assert.deepStrictEqual(E.filterDef('nope' as E.FilterId).id, 'original')
  ok('editor: each filter tints the way its name says; original changes nothing')

  // drawing
  assert.strictEqual(E.strokePath([], 100, 100), '')
  assert.strictEqual(E.strokePath([0.1, 0.2], 100, 100), 'M10.0 20.0 L10.0 20.0')
  assert.strictEqual(E.strokePath([0.1, 0.2, 0.3, 0.4, 0.5, 0.2], 100, 200), 'M10.0 40.0 Q10.0 40.0 20.0 60.0 Q30.0 80.0 40.0 60.0 L50.0 40.0')
  assert.deepStrictEqual(E.addPoint([], 1.5, -1), [1, 0])
  assert.deepStrictEqual(E.addPoint([0.5, 0.5], 0.501, 0.501), [0.5, 0.5])
  assert.deepStrictEqual(E.addPoint([0.5, 0.5], 0.51, 0.5), [0.5, 0.5, 0.51, 0.5])
  assert.notStrictEqual(E.overlayId('t'), E.overlayId('t'))
  assert.ok(E.overlayId('txt').startsWith('txt'))
  assert.deepStrictEqual(E.moveOverlay(path, 0.1, -0.1), { ...path, points: [0.3, 0.2, 0.7, 0.6] })
  assert.deepStrictEqual(E.moveOverlay(text, 0.9, -0.9), { ...text, x: 1, y: 0 })
  assert.deepStrictEqual(E.moveOverlay(img, 0.1, 0.1), { ...img, x: 0.3, y: 0.4 })
  assert.strictEqual(E.scaleOverlay(path, 3), path)
  assert.deepStrictEqual(E.scaleOverlay(img, 2), { ...img, w: 0.4 })
  assert.deepStrictEqual(E.scaleOverlay(img, 100), { ...img, w: 1 })        // factor capped at 5
  assert.deepStrictEqual(E.scaleOverlay(img, 0.01), { ...img, w: 0.05 })    // never smaller than 0.05
  assert.deepStrictEqual(E.scaleOverlay(text, 0.01), { ...text, size: 0.02 })
  assert.deepStrictEqual(E.scaleOverlay(text, 9), { ...text, size: 0.5 })
  assert.deepStrictEqual(E.scaleOverlay({ ...text, size: 0.3 }, 3), { ...text, size: 0.6 })
  ok('editor: strokes, point thinning, moving and resizing within limits')

  // what is sent to the native renderer
  const emoji: E.Overlay = { type: 'emoji', id: 'e', text: '😀', size: 0.1, x: 0.5, y: 0.5 }
  const spec = E.imageRenderSpec('file://a.jpg', { rotation: 90, crop: half, filter: 'original', overlays: [path, text, emoji, img] }, 'standard')
  assert.deepStrictEqual(spec, {
    uri: 'file://a.jpg', rotation: 90, crop: half, matrix: null, maxSide: 1600, quality: 80,
    overlays: [
      { type: 'path', color: '#fff', width: 0.01, points: [0.2, 0.3, 0.6, 0.7] },
      { type: 'text', text: 'hi', color: '#fff', size: 0.1, bg: 'none', bgColor: '#000', x: 0.2, y: 0.3, rotation: 0, bold: true },
      { type: 'emoji', text: '😀', size: 0.1, x: 0.5, y: 0.5, rotation: 0, color: '#FFFFFF' },
      { type: 'image', uri: 'f', w: 0.2, x: 0.2, y: 0.3, rotation: 0 }
    ]
  })
  assert.deepStrictEqual(E.imageRenderSpec('u', { ...E.EMPTY_EDIT, filter: 'mono' }, 'hd').matrix, E.colorMatrix20('mono'))
  assert.deepStrictEqual(E.photoOutput('hd'), { maxSide: 4096, quality: 92 })
  const vs = E.videoExportSpec('v', { ...E.EMPTY_EDIT, filter: 'vivid', overlays: [{ ...text, rotation: 15 }] }, { startMs: -5.4, endMs: 9999.6 }, { maxShortSide: 720, maxLongSide: 1280, videoBitrate: 2e6 }, { hd: false, removeAudio: true, music: { uri: 'm', startMs: -2 } })
  assert.strictEqual(vs.startMs, 0)
  assert.strictEqual(vs.endMs, 10000)
  assert.deepStrictEqual(vs.filter, { m3: E.filterDef('vivid').m3.map((v) => Math.round(v * 10000) / 10000), contrast: 0.08, brightness: 0 })
  assert.strictEqual((vs.overlays[0] as { rotation: number }).rotation, 15)
  assert.deepStrictEqual([vs.hd, vs.removeAudio, vs.music, vs.maxShortSide, vs.videoBitrate], [false, true, { uri: 'm', startMs: 0 }, 720, 2e6])
  const plain = E.videoExportSpec('v', E.EMPTY_EDIT, { startMs: 0, endMs: 1 }, { maxShortSide: 1, maxLongSide: 1, videoBitrate: 1 }, { hd: true })
  assert.deepStrictEqual([plain.filter, plain.music, plain.removeAudio], [null, null, false])
  ok('editor: exactly what reaches the photo renderer and the video exporter')

  // quality plans and sizes
  const src = (w: number, h: number, ms: number, bytes: number) => ({ width: w, height: h, durationMs: ms, size: bytes })
  assert.strictEqual(E.sourceBitrate(src(1, 1, 10_000, 2_500_000)), 2_000_000)
  assert.strictEqual(E.sourceBitrate(src(1, 1, 0, 5)), 0)
  assert.strictEqual(E.sourceBitrate(src(1, 1, 5, 0)), 0)
  assert.strictEqual(E.chatVideoPlan(src(1920, 1080, 10_000, 10_000_000), false, true), null)                  // HD, unedited: as is
  assert.deepStrictEqual(E.chatVideoPlan(src(1920, 1080, 10_000, 10_000_000), true, true), { maxShortSide: 1080, maxLongSide: 1920, videoBitrate: 8_000_000 })
  assert.strictEqual(E.chatVideoPlan(src(1920, 1080, 10_000, 1_000_000), true, true)!.videoBitrate, 2_000_000)  // floor
  assert.strictEqual(E.chatVideoPlan(src(1920, 1080, 10_000, 100_000_000), true, true)!.videoBitrate, 10_000_000) // cap
  assert.strictEqual(E.chatVideoPlan(src(1920, 1080, 0, 0), true, true)!.videoBitrate, 8_000_000)               // unknown
  assert.strictEqual(E.chatVideoPlan(src(1280, 720, 10_000, 3_000_000), false, false), null)                   // already small
  assert.strictEqual(E.chatVideoPlan(src(1280, 720, 10_000, 3_250_000), false, false), null)                   // 2.6 Mbit/s exactly
  assert.deepStrictEqual(E.chatVideoPlan(src(1280, 720, 10_000, 3_300_000), false, false), { maxShortSide: 720, maxLongSide: 1280, videoBitrate: 2_000_000 })
  assert.ok(E.chatVideoPlan(src(1920, 1080, 10_000, 1_000_000), false, false))                                  // bigger than 720p
  assert.ok(E.chatVideoPlan(src(1280, 720, 10_000, 1_000_000), true, false))                                    // edited
  assert.ok(E.chatVideoPlan(src(0, 0, 10_000, 1_000_000), false, false))                                        // unknown size
  assert.ok(E.chatVideoPlan(src(1280, 720, 0, 0), false, false))                                                // unknown bitrate
  assert.deepStrictEqual(E.statusVideoPlan(true), { maxShortSide: 1080, maxLongSide: 1920, videoBitrate: 5_000_000 })
  assert.deepStrictEqual(E.statusVideoPlan(false), { maxShortSide: 720, maxLongSide: 1280, videoBitrate: 2_500_000 })
  assert.deepStrictEqual(E.statusVideoPlan(true, 2), { maxShortSide: 720, maxLongSide: 1280, videoBitrate: 625_000 })
  assert.ok(E.estimateBytes(30_000, 5_000_000) < 25 * 1024 * 1024)
  assert.strictEqual(E.estimateBytes(1000, 872_000), 125_000)
  assert.strictEqual(E.estimateBytes(-5, 1), 0)
  assert.strictEqual(E.selectionBytes(src(1, 1, 10_000, 1000), { startMs: 2000, endMs: 7000 }), 500)
  assert.strictEqual(E.selectionBytes(src(1, 1, 0, 1000), { startMs: 0, endMs: 7000 }), 0)
  assert.strictEqual(E.selectionBytes(src(1, 1, 10, 0), { startMs: 0, endMs: 7000 }), 0)
  assert.strictEqual(E.selectionBytes(src(1, 1, 10_000, 1000), { startMs: 7000, endMs: 2000 }), 0)
  assert.deepStrictEqual([0, -1, NaN, 100, 1024, 512_000, 1024 * 1024, 5.5 * 1024 * 1024, 1024 ** 3, 2.25 * 1024 ** 3].map(E.formatBytes),
    ['0 KB', '0 KB', '0 KB', '1 KB', '1 KB', '500 KB', '1.0 MB', '5.5 MB', '1.00 GB', '2.25 GB'])
  assert.deepStrictEqual([0, 7_000, 65_000, 3_723_000, -9].map(E.formatMs), ['0:00', '0:07', '1:05', '1:02:03', '0:00'])
  assert.deepStrictEqual([E.msAt(50, 100, 10_000), E.msAt(150, 100, 10_000), E.msAt(-5, 100, 10_000), E.msAt(5, 0, 10_000)], [5000, 10_000, 0, 0])
  assert.deepStrictEqual(E.defaultTrim(40_000, 30_000), { startMs: 0, endMs: 30_000 })
  assert.deepStrictEqual(E.defaultTrim(-1, null), { startMs: 0, endMs: 0 })
  assert.strictEqual(E.isTrimmed({ startMs: 50, endMs: 9950 }, 10_000), false)
  assert.strictEqual(E.isTrimmed({ startMs: 51, endMs: 10_000 }, 10_000), true)
  assert.strictEqual(E.isTrimmed({ startMs: 0, endMs: 9949 }, 10_000), true)
  ok('editor: HD/Standard plans, size estimates and labels')

  // collage + music + whole doc
  assert.deepStrictEqual(E.COLLAGES, [{ id: 'two-v', count: 2 }, { id: 'two-h', count: 2 }, { id: 'three', count: 3 }, { id: 'four', count: 4 }])
  const r4 = (c: E.CropRect) => ({ x: Math.round(c.x * 1e4) / 1e4, y: Math.round(c.y * 1e4) / 1e4, w: Math.round(c.w * 1e4) / 1e4, h: Math.round(c.h * 1e4) / 1e4 })
  assert.deepStrictEqual(E.collageCells('two-v', 0.1, 1).map(r4), [{ x: 0, y: 0, w: 1, h: 0.45 }, { x: 0, y: 0.55, w: 1, h: 0.45 }])
  assert.deepStrictEqual(E.collageCells('two-h', 0.1, 1).map(r4), [{ x: 0, y: 0, w: 0.45, h: 1 }, { x: 0.55, y: 0, w: 0.45, h: 1 }])
  assert.deepStrictEqual(E.collageCells('three', 0.1, 0.5).map(r4), [{ x: 0, y: 0, w: 1, h: 0.475 }, { x: 0, y: 0.525, w: 0.45, h: 0.475 }, { x: 0.55, y: 0.525, w: 0.45, h: 0.475 }])
  assert.deepStrictEqual(E.collageCells('four', 0.1, 1).map(r4), [{ x: 0, y: 0, w: 0.45, h: 0.45 }, { x: 0.55, y: 0, w: 0.45, h: 0.45 }, { x: 0, y: 0.55, w: 0.45, h: 0.45 }, { x: 0.55, y: 0.55, w: 0.45, h: 0.45 }])
  const cs = E.collageSpec('four', ['a', 'b', 'c'])
  assert.deepStrictEqual([cs.width, cs.height, cs.bg, cs.quality, cs.cells.length, cs.cells[2].uri], [1080, 1920, '#000000', 88, 3, 'c'])
  assert.deepStrictEqual(E.musicClip(200_000, 190_000), { startMs: 170_000, endMs: 200_000 })
  assert.deepStrictEqual(E.musicClip(20_000, 5_000), { startMs: 0, endMs: 20_000 })
  assert.deepStrictEqual(E.musicClip(200_000, -5), { startMs: 0, endMs: 30_000 })
  assert.strictEqual(E.docEdited(null), false)
  assert.strictEqual(E.docEdited(E.EMPTY_DOC), false)
  assert.strictEqual(E.docEdited({ ...E.EMPTY_DOC, removeAudio: true }), true)
  assert.strictEqual(E.docEdited({ ...E.EMPTY_DOC, music: { uri: 'm', startMs: 0 } }), true)
  assert.strictEqual(E.docEdited({ ...E.EMPTY_DOC, trim: { startMs: 2000, endMs: 9000 } }, 10_000), true)
  assert.strictEqual(E.docEdited({ ...E.EMPTY_DOC, trim: { startMs: 2000, endMs: 9000 } }, 0), false)
  assert.strictEqual(E.docEdited({ ...E.EMPTY_DOC, trim: { startMs: 0, endMs: 10_000 } }, 10_000), false)
  assert.deepStrictEqual(E.effectiveTrim(E.EMPTY_DOC, 40_000, 30_000), { startMs: 0, endMs: 30_000 })
  assert.deepStrictEqual(E.effectiveTrim({ ...E.EMPTY_DOC, trim: { startMs: 5000, endMs: 45_000 } }, 60_000, 30_000), { startMs: 5000, endMs: 35_000 })
  assert.deepStrictEqual(E.effectiveTrim({ ...E.EMPTY_DOC, trim: { startMs: 5000, endMs: 15_000 } }, 60_000, 30_000), { startMs: 5000, endMs: 15_000 })
  assert.deepStrictEqual(E.effectiveTrim({ ...E.EMPTY_DOC, trim: { startMs: 5000, endMs: 45_000 } }, 60_000, null), { startMs: 5000, endMs: 45_000 })
  ok('editor: collage cells, 30 s music clip, and what counts as "edited"')
}

async function misc() {
  // BUG FIXED 26 Nov: "Happy birthday Neetha" named "Happy"; a bare "Birthday" named nobody
  const names: [string, string][] = [["Neetha's birthday", 'Neetha'], ['Neetha birthday', 'Neetha'], ['Birthday of Neetha', 'Neetha'], ['Birthday - Neetha', 'Neetha'],
    ["Neetha's Bday 🎂", 'Neetha'], ["my sister's birthday", 'sister'], ['  neetha’s  birthday ', 'neetha'], ['Neetha Rao birthday party', 'Neetha Rao'],
    ['Birthday: Ravi Kumar', 'Ravi Kumar'], ["Neetha's b'day", 'Neetha'], ['Happy birthday Neetha', 'Neetha'], ['Happy Birthday, Ravi!', 'Ravi'],
    ['Birthday for Swetha', 'Swetha'], ['Our dad’s birthday', 'dad']]
  for (const [l, want] of names) assert.strictEqual(B.nameFromLabel(l), want, l)
  const day = new Date(2026, 10, 17, 9, 0)
  const lines = B.bannerLines([
    { id: 'a', label: 'Wedding anniversary', month: 11, day: 17 },
    { id: 'b', label: "Neetha's birthday", month: 11, day: 17 },
    { id: 'c', label: 'Birthday', month: 11, day: 17 },
    { id: 'd', label: "Ravi's birthday", relation: 'brother', month: 11, day: 17 },
    { id: 'e', label: "Sita's birthday", month: 11, day: 18 },
    null as never,
    { id: 'f', label: 'x', month: '11' as never, day: 17 }
  ], day)
  assert.deepStrictEqual(lines, [
    { id: 'b', kind: 'birthday', name: 'Neetha', pronoun: 'their' },
    { id: 'd', kind: 'birthday', name: 'Ravi', pronoun: 'his' },
    { id: 'a', kind: 'other', label: 'Wedding anniversary' },
    { id: 'c', kind: 'other', label: 'Birthday' }
  ])
  assert.strictEqual(B.bannerLines(undefined, day).length, 0)
  assert.strictEqual(r23MStrings.en['r23m.bday.their'].replace('{name}', 'Neetha'), "Today is Neetha's birthday 🎉")
  assert.strictEqual(B.pronounFor({ label: "Amma's birthday" }), 'her')
  assert.strictEqual(B.pronounFor({ label: 'x', relation: 'Father' }), 'his')
  assert.strictEqual(B.pronounFor({ label: 'mom and dad anniversary' }), 'their')
  assert.strictEqual(B.isBirthday({ label: 'పుట్టినరోజు' }), true)
  assert.strictEqual(B.isBirthday({ label: 'Birthdays list' }), false)
  ok('banner: names from many label styles (bugs fixed), birthdays first, unknown gender reads "Today is Neetha\'s birthday"')

  // dates: 29 Feb on 28 Feb only in non-leap years; midnight timer; day key
  assert.strictEqual(B.isToday({ month: 2, day: 29 }, new Date(2027, 1, 28)), true)
  assert.strictEqual(B.isToday({ month: 2, day: 29 }, new Date(2028, 1, 28)), false)
  assert.strictEqual(B.isToday({ month: 2, day: 29 }, new Date(2028, 1, 29)), true)
  assert.strictEqual(B.isToday({ month: 2, day: 29 }, new Date(2100, 1, 28)), true)   // 2100 is not a leap year
  assert.strictEqual(B.isToday({ month: 2, day: 29 }, new Date(2000, 1, 28)), false)  // 2000 is
  assert.strictEqual(B.isToday({ month: 3, day: 1 }, new Date(2027, 1, 28)), false)
  assert.strictEqual(B.isToday({ month: 11, day: 17 }, new Date(2026, 10, 18, 0, 0, 0)), false)
  assert.strictEqual(B.isToday({ month: 11, day: 17 }, new Date(2026, 10, 17, 23, 59, 59)), true)
  assert.strictEqual(B.msUntilNextMidnight(new Date(2026, 10, 17, 23, 59, 59)), 2000)
  assert.strictEqual(B.msUntilNextMidnight(new Date(2026, 10, 17, 0, 0, 0, 500)), 24 * 3600_000 + 500)
  assert.strictEqual(B.msUntilNextMidnight(new Date(2026, 10, 18, 0, 0, 0, 900)), 24 * 3600_000 + 100)
  assert.strictEqual(B.dayKey(new Date(2026, 0, 5)), '2026-01-05')
  assert.strictEqual(B.fill('{name} has {n} {x}', { name: 'A', n: 2 }), 'A has 2 {x}')
  ok('banner: 29 Feb, leap years, from 00:00 to 23:59 and the midnight refresh')

  // reminders ring like a call
  const all = { android: true, available: true, notifications: true, exact: true, fullScreen: true }
  assert.strictEqual(R.ringIssue(all), null)
  assert.strictEqual(R.ringIssue({ ...all, android: false, available: false }), null)
  assert.strictEqual(R.ringIssue({ ...all, available: false, notifications: false }), 'old')
  assert.strictEqual(R.ringIssue({ ...all, notifications: false, exact: false }), 'notifications')
  assert.strictEqual(R.ringIssue({ ...all, exact: false, fullScreen: false }), 'exact')
  assert.strictEqual(R.ringIssue({ ...all, fullScreen: false }), 'fullScreen')
  const rec = { id: 'r1', label: 'Call Neetha', dueAt: '2026-11-26T10:30:00Z', state: 'SCHEDULED' }
  assert.deepStrictEqual(R.remindersIn({ actions: [
    { tool: 'create_reminder', ok: true, record: rec }, { tool: 'update_reminder', ok: true, record: { ...rec, id: 'r2' } },
    { tool: 'create_reminder', ok: false, record: { ...rec, id: 'r3' } }, { tool: 'send_message', ok: true, record: { ...rec, id: 'r4' } },
    { tool: 'create_reminder', ok: true, record: { ...rec, id: 'r5', state: 'DONE' } }, { tool: 'create_reminder', ok: true, record: { ...rec, id: 5 } },
    { tool: 'create_reminder', ok: true, record: null }, null as never
  ] }).map((r) => r.id), ['r1', 'r2'])
  assert.deepStrictEqual(R.remindersIn({ status: 'DONE', action: 'reminder.create', data: { reminderId: 'x', dueAt: 'd', label: 'L' } }),
    [{ id: 'x', label: 'L', dueAt: 'd', at: null, state: 'SCHEDULED', kind: 'REMINDER' }])
  assert.deepStrictEqual(R.remindersIn({ status: 'DONE', action: 'reminder.create', data: { reminderId: 'x', dueAt: 'd' } })[0].label, '')
  assert.deepStrictEqual(R.remindersIn({ status: 'PENDING', action: 'reminder.create', data: { reminderId: 'x', dueAt: 'd' } }), [])
  assert.deepStrictEqual(R.remindersIn({ status: 'DONE', action: 'call', data: { reminderId: 'x', dueAt: 'd' } }), [])
  assert.deepStrictEqual(R.remindersIn({ status: 'DONE', action: 'reminder.create', data: { reminderId: 1, dueAt: 'd' } }), [])
  assert.deepStrictEqual(R.remindersIn({ status: 'DONE', action: 'reminder.create', data: { reminderId: 'x', dueAt: 1 } }), [])
  assert.deepStrictEqual(R.remindersIn({ status: 'DONE', action: 'reminder.create', actions: [{ tool: 'x', ok: true }], data: { reminderId: 'x', dueAt: 'd' } }), [])
  assert.deepStrictEqual(R.remindersIn(null), [])
  ok('reminders: which permission is missing (in order), and which Hey Exi answers schedule a ringing alarm')

  // Settings tab menu
  assert.deepStrictEqual(MM.MORE_MENU.map((m) => [m.id, m.route, m.icon]), [
    ['privacy', '/privacy', 'shield-checkmark'], ['notifications', '/settings/notifications', 'notifications'], ['lists', '/lists', 'list'], ['themes', '/settings/appearance', 'color-palette'],
    ['memory', '/settings/memory', 'sparkles'], ['devices', '/settings/devices', 'phone-portrait'], ['settings', '/settings', 'settings']])
  assert.deepStrictEqual(MM.MORE_MENU.map((m) => [m.label, m.sub]), [
    ['privacy.title', 'more.privacy.sub'], ['more.notifications', 'more.notifications.sub'], ['more.lists', 'more.lists.sub'], ['more.themes', 'more.themes.sub'],
    ['more.memory', 'more.memory.sub'], ['more.devices', 'more.devices.sub'], ['more.allSettings', 'more.settings.sub']])
  assert.deepStrictEqual([...MM.REMOVED_FROM_MORE], ['/status', '/contacts', '/settings/linked-devices', '/starred'])
  for (const r of MM.REMOVED_FROM_MORE) assert.ok(!MM.MORE_MENU.some((m) => m.route === r))
  ok('settings tab: exactly the seven items, in order, with their screens; removed items stay gone')

  // status: no gallery saving, permission states, paging
  assert.strictEqual(SR.isStatusTransfer('status_abc'), true)
  assert.strictEqual(SR.isStatusTransfer('chat_abc'), false)
  assert.strictEqual(SR.isStatusTransfer(5 as never), false)
  assert.strictEqual(await SR.withTimeout(Promise.resolve(3), 50), 3)
  await assert.rejects(SR.withTimeout(new Promise(() => {}), 10, 'slow'), /slow/)
  await assert.rejects(SR.withTimeout(Promise.reject(new Error('boom')), 50), /boom/)
  assert.deepStrictEqual([
    SR.galleryAccess(null), SR.galleryAccess({ granted: true }, true), SR.galleryAccess({ granted: true }), SR.galleryAccess({ granted: true, accessPrivileges: 'limited' }),
    SR.galleryAccess({ granted: false, accessPrivileges: 'all' }), SR.galleryAccess({ granted: false, accessPrivileges: 'limited' }),
    SR.galleryAccess({ granted: false, canAskAgain: false }), SR.galleryAccess({ granted: false }), SR.galleryAccess({ granted: false, canAskAgain: true, accessPrivileges: 'none' })
  ], ['unknown', 'error', 'all', 'limited', 'all', 'limited', 'blocked', 'denied', 'denied'])
  const p0: SR.PageState = { token: 1, more: true, loading: false }
  assert.deepStrictEqual(SR.startLoad(p0, true), { token: 2, after: undefined, more: true, loading: true })
  assert.deepStrictEqual(SR.startLoad({ ...p0, after: 'c' }, false), { token: 1, after: 'c', more: true, loading: true })
  assert.strictEqual(SR.startLoad({ ...p0, loading: true }, false), null)
  assert.strictEqual(SR.startLoad({ ...p0, more: false }, false), null)
  assert.deepStrictEqual(SR.startLoad({ ...p0, loading: true, more: false }, true)?.token, 2)
  assert.strictEqual(SR.finishLoad(p0, 9, { endCursor: 'x', hasNextPage: true }), null)                       // a stale page is dropped
  assert.deepStrictEqual(SR.finishLoad(p0, 1, { endCursor: 'x', hasNextPage: true }), { token: 1, after: 'x', more: true, loading: false })
  assert.deepStrictEqual(SR.finishLoad({ ...p0, after: 'y' }, 1, { endCursor: 'x' }), { token: 1, after: 'x', more: false, loading: false })
  assert.deepStrictEqual(SR.finishLoad({ ...p0, after: 'y' }, 1, null), { token: 1, after: 'y', more: false, loading: false })  // failed: stop, never spin
  ok('status: viewed statuses never touch the gallery; gallery permission states; loading can never spin forever')
}

function rest() {
  // ---- Ludo screen
  const players = [{ userId: 'a', seat: 0, left: false }, { userId: 'b', seat: 1, left: true }, { userId: 'c', seat: 3, left: false }]
  assert.deepStrictEqual(L.colorChoices(players as never, 'c'), [
    { seat: 0, key: 'red', takenBy: 'a', mine: false, free: false },
    { seat: 1, key: 'green', takenBy: null, mine: false, free: true },         // b left: green is free again
    { seat: 3, key: 'blue', takenBy: 'c', mine: true, free: false },
    { seat: 2, key: 'yellow', takenBy: null, mine: false, free: true }])
  assert.strictEqual(L.colorChoices(players as never, null)[0].mine, false)
  assert.deepStrictEqual(L.seatsAtTable([{ seat: 3 }, { seat: -1 }, { seat: 4 }, { seat: 0 }] as never, { tokens: { '2': [], '9': [], '-1': [] } } as never), [0, 2, 3])
  assert.deepStrictEqual(L.seatsAtTable([{ seat: 1 }] as never, null), [1])
  const view = { turnSeat: 1, phase: 'ROLL', tokens: { '0': [57, 57, 3, -1], '1': [5], '2': [57, 57, 57, 57], '3': [] }, finished: [2], away: [1, 3], eliminated: [3], robotTurns: { '1': 2 }, maxRobotTurns: 5, left: [], tokensPer: 4 }
  const st = (seat: number, pl: { left?: boolean } | null = {}, playing = true) => L.seatStatus(view as never, seat, pl as never, playing)
  assert.deepStrictEqual(st(0), { kind: 'idle', robotTurns: 0, maxRobotTurns: 5, home: 2, total: 4, place: null, robotNow: false })
  assert.deepStrictEqual(st(1), { kind: 'away', robotTurns: 2, maxRobotTurns: 5, home: 0, total: 1, place: null, robotNow: true })
  assert.strictEqual(st(1, {}, false).robotNow, false)
  assert.deepStrictEqual(st(2), { kind: 'finished', robotTurns: 0, maxRobotTurns: 5, home: 4, total: 4, place: 1, robotNow: false })
  assert.deepStrictEqual(st(3), { kind: 'eliminated', robotTurns: 0, maxRobotTurns: 5, home: 0, total: 4, place: null, robotNow: false })
  assert.strictEqual(st(0, { left: true }).kind, 'left')
  assert.strictEqual(L.seatStatus({ ...view, left: [0] } as never, 0, {} as never).kind, 'left')
  assert.strictEqual(st(0, null).kind, 'empty')
  assert.strictEqual(L.seatStatus({ ...view, away: [], turnSeat: 0 } as never, 0, {} as never).kind, 'turn')
  assert.strictEqual(L.seatStatus({ ...view, away: [], turnSeat: 0, phase: 'DONE' } as never, 0, {} as never).kind, 'idle')
  assert.strictEqual(L.seatStatus({ turnSeat: 0, phase: 'ROLL' } as never, 0, {} as never).total, 4)
  assert.strictEqual(L.seatStatus({ turnSeat: 0, phase: 'ROLL', tokensPer: 2 } as never, 0, {} as never).total, 2)
  assert.strictEqual(L.seatStatus({ turnSeat: 0, phase: 'ROLL', robotTurns: { '0': 'x' } } as never, 0, {} as never).robotTurns, 0)
  assert.strictEqual(L.seatStatus({ turnSeat: 0, phase: 'ROLL' } as never, 0, {} as never).maxRobotTurns, 5)
  assert.strictEqual(L.iAmAway(view as never, 1), true)
  assert.strictEqual(L.iAmAway(view as never, 0), false)
  assert.strictEqual(L.iAmAway(view as never, null), false)
  assert.deepStrictEqual(L.robotChance({ robotTurns: 7, maxRobotTurns: 5 }), { used: 5, left: 0, max: 5 })
  assert.deepStrictEqual(L.robotChance({ robotTurns: -1, maxRobotTurns: 5 }), { used: 0, left: 5, max: 5 })
  ok('ludo screen: colour picker, seats at the table, each player card status (turn/away/robot/finished/eliminated/left)')

  assert.deepStrictEqual(L.ludoPath(3, 7), [4, 5, 6, 7])
  assert.deepStrictEqual(L.ludoPath(55, 60), [56, 57])
  assert.deepStrictEqual(L.ludoPath(-1, 0), [0])
  assert.deepStrictEqual(L.ludoPath(-1, 4), [4])
  assert.deepStrictEqual(L.ludoPath(20, -1), [-1])                     // captured: straight back to base
  assert.deepStrictEqual(L.ludoPath(20, 10), [10])
  assert.deepStrictEqual(L.ludoPath(5, 5), [])
  assert.deepStrictEqual(L.ludoPath(NaN, 5), [])
  assert.deepStrictEqual(L.ludoPath(5, Infinity), [])
  assert.deepStrictEqual(L.homeArrivals({ '0': [57, 3], '1': [57] }, { '0': [57, 57], '1': [57], '2': [58] }), { 0: 1, 2: 1 })
  assert.deepStrictEqual(L.homeArrivals({ '0': [57, 57] }, { '0': [57, 3] }), {})
  assert.deepStrictEqual(L.homeArrivals(null, { '0': [57] }), {})
  assert.deepStrictEqual(L.homeArrivals({ '0': [] }, null), {})
  assert.deepStrictEqual([L.diceSpot(null, 1), L.diceSpot(1, 1), L.diceSpot(2, 1), L.diceSpot(2, null), L.diceSpot(0, 0)], [null, 'center', 'avatar', 'avatar', 'center'])
  const room = { myTurn: true, mySeat: 1, state: 'PLAYING' }
  const v1 = { turnSeat: 1, phase: 'ROLL' }
  assert.strictEqual(L.canRollNow(room as never, v1 as never, false), true)
  assert.strictEqual(L.canRollNow(room as never, v1 as never, true), false)
  assert.strictEqual(L.canRollNow(room as never, v1 as never, false, true), false)
  assert.strictEqual(L.canRollNow({ ...room, state: 'LOBBY' } as never, v1 as never, false), false)
  assert.strictEqual(L.canRollNow({ ...room, myTurn: false } as never, v1 as never, false), false)
  assert.strictEqual(L.canRollNow(room as never, { ...v1, turnSeat: 2 } as never, false), false)
  assert.strictEqual(L.canRollNow(room as never, { ...v1, phase: 'MOVE' } as never, false), false)
  ok('ludo screen: token walks square by square, captures jump home, Home sparkle, big dice only on my turn')

  assert.strictEqual(L.ludoFixedHeight(), 52 + 88 + 22 + 32)
  const small = L.ludoFitFor(360, 640, { top: 24, bottom: 48 }), big = L.ludoFitFor(412, 915, { top: 24, bottom: 24 })
  assert.strictEqual(small.boardArea, 640 - 72 - 56 - 194)
  assert.ok(small.fits && big.fits && big.cell >= small.cell)
  assert.strictEqual(L.ludoFitFor(360, 300, { top: 0, bottom: 0 }).fits, false)
  assert.strictEqual(L.stillMine({ players: [{ userId: 'me', left: false }], state: 'PLAYING' } as never, 'me'), true)
  assert.strictEqual(L.stillMine({ players: [{ userId: 'me', left: true }], state: 'PLAYING' } as never, 'me'), false)
  assert.strictEqual(L.stillMine({ players: [{ userId: 'x', left: false }], state: 'PLAYING' } as never, 'me'), false)
  assert.strictEqual(L.stillMine(null, 'me'), false)
  assert.strictEqual(L.stillMine({ players: [], state: 'PLAYING' } as never, null), false)
  assert.deepStrictEqual(L.rankingMarks({ eliminated: [3], left: [] }, [{ userId: 'a', seat: 0, left: true }, { userId: 'c', seat: 3, left: true }, { userId: 'd', seat: 1, left: false }] as never), { a: 'left', c: 'eliminated', d: null })
  assert.deepStrictEqual(L.rankingMarks(null, [{ userId: 'a', seat: 0, left: false }] as never), { a: null })
  ok('ludo screen: fits small phones, leaver no longer sees the game, final ranking marks Eliminated / Left')

  // ---- per-contact notifications
  assert.deepStrictEqual(N.MSG_TONES, ['default', 'personal', 'group', 'community', 'soft', 'none'])
  assert.deepStrictEqual(N.CALL_TONES, ['default', 'exiwave', 'silent'])
  assert.deepStrictEqual(N.VIBRATION, { short: [0, 120], long: [0, 600, 200, 600] })
  assert.strictEqual(N.isCustomNotify(null), false)
  assert.strictEqual(N.isCustomNotify(N.DEFAULT_NOTIFY), false)
  assert.strictEqual(N.isCustomNotify({ ...N.DEFAULT_NOTIFY, ringtone: 'silent' }), true)
  assert.strictEqual(N.isCustomNotify({ ...N.DEFAULT_NOTIFY, vibrate: 'off' }), true)
  assert.strictEqual(N.isCustomNotify({ ...N.DEFAULT_NOTIFY, tone: 'soft' }), true)
  const ids = { direct: 'personal-v3', group: 'group-v3' }
  assert.deepStrictEqual(N.channelSpec(null, 'group', ids), { id: 'group-v3', sound: 'group.wav', enableVibrate: true, vibrationPattern: [0, 200, 100, 200, 100, 200], custom: false })
  assert.deepStrictEqual(N.channelSpec({ ...N.DEFAULT_NOTIFY, ringtone: 'silent' }, 'direct', ids).custom, false)   // ringtone is for calls only
  // BUG FIXED 26 Nov: the same id for direct and group with default vibration but different patterns
  const sd = N.channelSpec({ tone: 'soft', ringtone: 'default', vibrate: 'default' }, 'direct', ids)
  const sg = N.channelSpec({ tone: 'soft', ringtone: 'default', vibrate: 'default' }, 'group', ids)
  assert.notStrictEqual(sd.id, sg.id)
  assert.deepStrictEqual(sd, { id: 'exi-c-soft-defaultd-v1', sound: 'received.wav', enableVibrate: true, vibrationPattern: [0, 250, 150, 250], custom: true })
  assert.deepStrictEqual(sg.vibrationPattern, [0, 200, 100, 200, 100, 200])
  assert.deepStrictEqual(N.channelSpec({ tone: 'none', ringtone: 'default', vibrate: 'long' }, 'direct', ids), { id: 'exi-c-none-long-v1', sound: null, enableVibrate: true, vibrationPattern: [0, 600, 200, 600], custom: true })
  assert.deepStrictEqual(N.channelSpec({ tone: 'default', ringtone: 'default', vibrate: 'off' }, 'direct', ids), { id: 'exi-c-personal-off-v1', sound: 'personal.wav', enableVibrate: false, vibrationPattern: null, custom: true })
  assert.deepStrictEqual(N.channelSpec({ tone: 'community', ringtone: 'default', vibrate: 'short' }, 'group', ids).sound, 'community.wav')
  assert.deepStrictEqual(N.callAlert(null, { tone: 'phone', vibrate: true }), { ring: 'default', vibrate: true })
  assert.deepStrictEqual(N.callAlert({ ...N.DEFAULT_NOTIFY, ringtone: 'exiwave' }), { ring: 'bundled', vibrate: true })
  assert.deepStrictEqual(N.callAlert({ ...N.DEFAULT_NOTIFY, ringtone: 'silent', vibrate: 'off' }), { ring: 'none', vibrate: false })
  assert.deepStrictEqual(N.callAlert({ ...N.DEFAULT_NOTIFY, vibrate: 'short' }, { tone: 'phone', vibrate: true }), { ring: 'default', vibrate: true })
  assert.deepStrictEqual(N.sanitizeNotify({ tone: 'loud', ringtone: 'exiwave', vibrate: 7 }), { tone: 'default', ringtone: 'exiwave', vibrate: 'default' })
  assert.deepStrictEqual(N.sanitizeNotify('x'), N.DEFAULT_NOTIFY)
  ok('contact notifications: tones, vibration, call ringtone; direct and group never share a channel (bug fixed)')

  // ---- saving to the phone's contacts
  const norm = (r: string) => { const d = r.replace(/\D/g, ''); return d.length >= 10 ? '+91' + d.slice(-10) : null }
  assert.strictEqual(PS.sameName(' Neetha  Rao ', 'neetha rao'), true)
  assert.strictEqual(PS.sameName('', ''), false)
  assert.strictEqual(PS.sameName(null, undefined), false)
  assert.strictEqual(PS.sameName('Ｎｅｅｔｈａ', 'neetha'), true)                       // full-width letters (NFKC)
  assert.strictEqual(PS.cleanName('  A\n\tB   C '), 'A B C')
  assert.strictEqual(PS.cleanName('x'.repeat(100)).length, 80)
  assert.deepStrictEqual(PS.splitName(' Swetha  Sirikonda Rao '), { firstName: 'Swetha', lastName: 'Sirikonda Rao' })
  assert.deepStrictEqual(PS.splitName('Neetha'), { firstName: 'Neetha' })
  assert.deepStrictEqual(PS.splitName('  '), { firstName: '' })
  const book = [{ id: '1', name: 'Neetha', numbers: ['98480 12345'] }, { id: '2', name: 'Neetha R', numbers: ['+91-98480-12345'] }, { id: '3', name: 'Ravi', numbers: ['99999 11111'] }]
  assert.strictEqual(PS.findPhoneDuplicate(book, '+919848012345', norm)?.id, '1')
  assert.strictEqual(PS.findPhoneDuplicate(book, '+919848012345', norm, 'neetha r')?.id, '2')
  assert.strictEqual(PS.findPhoneDuplicate(book, '+910000000000', norm), null)
  assert.strictEqual(PS.findPhoneDuplicate(book, '', norm), null)
  assert.deepStrictEqual(PS.planPhoneWrite(book, 'Neetha R', '+919848012345', norm), { action: 'none', id: '2' })
  assert.deepStrictEqual(PS.planPhoneWrite(book, 'Ravi Kumar', '+919999911111', norm), { action: 'update', id: '3', from: 'Ravi' })
  assert.deepStrictEqual(PS.planPhoneWrite(book, 'Sita', '+918888888888', norm), { action: 'add' })
  const base = { exi: 'contact' as const, exiExisted: false, phone: null, userId: null, e164: '+91', name: 'A' }
  assert.deepStrictEqual(PS.outcomeLines(base), ['rcon.out.exiSaved'])
  assert.deepStrictEqual(PS.outcomeLines({ ...base, exiExisted: true, phone: 'added' }), ['rcon.out.exiUpdated', 'rcon.out.phoneAdded'])
  assert.deepStrictEqual(PS.outcomeLines({ ...base, exi: 'local', phone: 'updated' }), ['rcon.out.exiLocal', 'rcon.out.phoneUpdated'])
  assert.deepStrictEqual(PS.outcomeLines({ ...base, exi: 'failed', phone: 'unchanged' }), ['rcon.out.exiFailed', 'rcon.out.phoneSame'])
  assert.deepStrictEqual(PS.outcomeLines({ ...base, phone: 'denied' }), ['rcon.out.exiSaved', 'rcon.out.phoneDenied'])
  assert.deepStrictEqual(PS.outcomeLines({ ...base, phone: 'failed' }), ['rcon.out.exiSaved', 'rcon.out.phoneFailed'])
  assert.deepStrictEqual(PS.outcomeLines({ ...base, phone: 'unavailable' }), ['rcon.out.exiSaved', 'rcon.out.phoneUnavailable'])
  assert.deepStrictEqual(['denied', 'failed', 'added', 'unavailable', null].map((r) => PS.phoneSyncFailed(r as never)), [true, true, false, false, false])
  ok('phone contacts: duplicates by number (any format), rename instead of duplicate, every outcome message')

  // ---- in-app contact picker
  const rows = PK.buildPickerRows([
    { id: 'c1', name: ' Zara ', numbers: ['98480 12345', '+91 98480 12345', '12'], emails: [' z@x.in ', ' '] },
    { id: 'c2', name: '', numbers: ['99999 11111'] },
    { id: 'c3', name: 'Amit', numbers: ['88888 22222', '77777 33333'] },
    { id: 'c4', name: 'Nobody', numbers: [] },
    { id: 'c5', name: 'Bad', numbers: ['--'] }
  ], norm, (e) => (e === '+917777733333' ? 'u-amit' : e === '+919848012345' ? 'u-zara' : null))
  assert.deepStrictEqual(rows.on.map((r) => [r.name, r.userId, r.phones]), [['Amit', 'u-amit', ['+918888822222', '+917777733333']], ['Zara', 'u-zara', ['+919848012345', '12']]])
  assert.deepStrictEqual(rows.others.map((r) => [r.name, r.onExi]), [['+919999911111', false]])
  assert.deepStrictEqual(rows.on[1].emails, ['z@x.in'])
  assert.deepStrictEqual(PK.toContactCard(rows.on[0], '+917777733333'), { name: 'Amit', phones: ['+917777733333', '+918888822222'] })
  assert.deepStrictEqual(PK.toContactCard(rows.on[1], 'nope'), { name: 'Zara', phones: ['+919848012345', '12'], emails: ['z@x.in'] })
  assert.deepStrictEqual(PK.toContactCard(rows.on[1]), { name: 'Zara', phones: ['+919848012345', '12'], emails: ['z@x.in'] })
  ok('contact picker: every phone contact listed, ExiWave users first, the ExiWave number first on the shared card')

  // ---- contact info
  assert.strictEqual(CI.savedNameOf({ alias: '  ', phonebook: ' Neetha ', saved: 'N' }), 'Neetha')
  assert.strictEqual(CI.savedNameOf({ alias: 'Nee', phonebook: 'Neetha' }), 'Nee')
  assert.strictEqual(CI.savedNameOf({ saved: 'S' }), 'S')
  assert.strictEqual(CI.isUnknownNumber({ alias: null, phonebook: '' }), true)
  assert.strictEqual(CI.contactTitle({}, '+91 98480', 'Unknown'), '+91 98480')
  assert.strictEqual(CI.contactTitle({}, '', 'Unknown'), 'Unknown')
  const e164 = (r: string) => norm(r)
  assert.strictEqual(CI.isOwnNumber('98480 12345', '+919848012345', e164), true)
  assert.strictEqual(CI.isOwnNumber('98480', '+919848012345', e164), false)               // too short to be a number
  assert.strictEqual(CI.isOwnNumber('98480 12346', '+919848012345', e164), false)
  assert.strictEqual(CI.isOwnNumber('98480 12345', null, e164), false)
  assert.strictEqual(CI.isOwnNumber('', '+919848012345', e164), false)
  assert.strictEqual(CI.isOwnNumber('9848012', '+919848012345', e164), false)              // can't be read as a full number
  const more = (n: number) => `+${n} more`
  assert.strictEqual(CI.commonGroupsLine([], 'No common groups', more), 'No common groups')
  assert.strictEqual(CI.commonGroupsLine(null, 'No common groups', more), 'No common groups')
  assert.strictEqual(CI.commonGroupsLine([{ id: '1', name: ' Evolve X Innovations ' }, { id: '2', name: ' ' }], 'none', more), 'Evolve X Innovations')
  assert.strictEqual(CI.commonGroupsLine([{ id: '1', name: 'A' }, { id: '2', name: 'B' }], 'none', more), 'A, B')
  assert.strictEqual(CI.commonGroupsLine([{ id: '1', name: 'A' }, { id: '2', name: 'B' }, { id: '3', name: 'C' }, { id: '4', name: 'D' }], 'none', more), 'A, B +2 more')
  assert.deepStrictEqual(CI.MUTE_CHOICES, [8, 168, 'always'])
  ok('contact info: saved-name order, own number recognised only when complete, groups in common line')

  // ---- status composing
  assert.strictEqual(SC.caretScrollY({ textLength: 100, caret: 50, contentHeight: 300, viewport: 400, lineHeight: 20 }), null)
  assert.strictEqual(SC.caretScrollY({ textLength: 100, caret: 50, contentHeight: 300, viewport: 0, lineHeight: 20 }), null)
  assert.strictEqual(SC.caretScrollY({ textLength: 100, caret: 100, contentHeight: 1000, viewport: 400, lineHeight: 20 }), 600)
  assert.strictEqual(SC.caretScrollY({ textLength: 0, caret: 0, contentHeight: 1000, viewport: 400, lineHeight: 20 }), 600)
  assert.strictEqual(SC.caretScrollY({ textLength: 100, caret: 50, contentHeight: 1000, viewport: 400, lineHeight: 20 }), 130)
  assert.strictEqual(SC.caretScrollY({ textLength: 100, caret: 10, contentHeight: 1000, viewport: 400, lineHeight: 20 }), 0)
  assert.strictEqual(SC.caretScrollY({ textLength: 100, caret: 99, contentHeight: 1000, viewport: 400, lineHeight: 20 }), 600)
  const w1 = SC.musicWave('Song'), w2 = SC.musicWave('Song'), w3 = SC.musicWave('Other')
  assert.strictEqual(w1.length, 28)
  assert.deepStrictEqual(w1, w2)
  assert.notDeepStrictEqual(w1, w3)
  assert.ok(w1.every((h) => h >= 8 && h < 30))
  assert.deepStrictEqual(SC.musicWave(''), SC.musicWave('music'))
  assert.strictEqual(SC.endsWithNewMention('', '@'), true)
  assert.strictEqual(SC.endsWithNewMention('hi', 'hi @'), false)
  assert.strictEqual(SC.endsWithNewMention('hi ', 'hi @'), true)
  assert.strictEqual(SC.endsWithNewMention('hi\n', 'hi\n@'), true)
  assert.strictEqual(SC.endsWithNewMention('mail', 'mail@'), false)                        // email, not a mention
  assert.strictEqual(SC.endsWithNewMention('hi ', 'hi @@'), false)                         // pasted, not typed
  assert.strictEqual(SC.endsWithNewMention('hi ', 'hi x'), false)
  const vv = { edited: false, durationMs: 30_000, size: 10e6, hd: false, width: 720, height: 1280, maxMs: 30_000, maxBytes: 25 * 1024 * 1024 }
  assert.strictEqual(SC.statusVideoNeedsExport(vv), false)
  assert.strictEqual(SC.statusVideoNeedsExport({ ...vv, durationMs: 30_500 }), false)
  assert.strictEqual(SC.statusVideoNeedsExport({ ...vv, durationMs: 30_501 }), true)
  assert.strictEqual(SC.statusVideoNeedsExport({ ...vv, size: vv.maxBytes + 1 }), true)
  assert.strictEqual(SC.statusVideoNeedsExport({ ...vv, size: vv.maxBytes }), false)
  assert.strictEqual(SC.statusVideoNeedsExport({ ...vv, width: 1080, height: 1920 }), true)
  assert.strictEqual(SC.statusVideoNeedsExport({ ...vv, width: 1080, height: 1920, hd: true }), false)
  assert.strictEqual(SC.statusVideoNeedsExport({ ...vv, edited: true }), true)
  ok('status: typing keeps the line in view, @ starts a mention only after a space, which videos must be re-made')

  // ---- version label (Settings → App version)
  const local = new Date(2026, 10, 17, 9, 6).toISOString()
  assert.strictEqual(V.updatedLabel(local), '17 Nov 2026, 9:06 AM')
  assert.strictEqual(V.updatedLabel(new Date(2026, 0, 5, 0, 0).toISOString()), '5 Jan 2026, 12:00 AM')
  assert.strictEqual(V.updatedLabel(new Date(2026, 11, 31, 12, 30).toISOString()), '31 Dec 2026, 12:30 PM')
  assert.strictEqual(V.updatedLabel(new Date(2026, 5, 1, 23, 59).toISOString()), '1 Jun 2026, 11:59 PM')
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((m) => V.updatedLabel(new Date(2026, m, 1, 13, 0).toISOString()).split(' ')[1]), ['Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov'])
  assert.strictEqual(V.updatedLabel(''), '')
  assert.strictEqual(V.updatedLabel(null), '')
  assert.strictEqual(V.updatedLabel('not a date'), '')
  assert.strictEqual(V.baseVersion('1.1.0 (2026-11-17 09:06)'), '1.1.0')
  assert.strictEqual(V.baseVersion(''), '1.0.0')
  assert.strictEqual(V.baseVersion(null), '1.0.0')
  assert.strictEqual(V.versionLine('1.1.0 (x)', local), 'ExiWave 1.1.0 · Updated 17 Nov 2026, 9:06 AM')
  assert.strictEqual(V.versionLine('1.1.0', null), 'ExiWave 1.1.0')
  assert.strictEqual(V.versionLine('1.1.0', local, 'అప్‌డేట్'), 'ExiWave 1.1.0 · అప్‌డేట్ 17 Nov 2026, 9:06 AM')
  ok('version label: every month, 12 AM/PM, bad dates hidden, the base version without the build time')
}

async function main() {
  await twoStep()
  chat()
  editor()
  await misc()
  rest()
  console.log(`r1126-mutation: ${n} checks passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })

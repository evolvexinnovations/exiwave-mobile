import './setup'
import assert from 'node:assert'
import {
  TIMER_CHOICES, timerKey, timerText, timerEvent, timerLineKey, timerPreviewKey, timerSystem, isTimerSystem, fillLine,
  replyKindOf, replyPreview, replyQuoteText, fileExt, replyIcon, hasThumb, shortDuration,
  statusIdOfReply, statusAuthorParam, statusQuoteDetail, messageInfoBuckets, denialKey, privacyRefusal,
  mentionsAll, allMatches, highlightNames, mentionOf, mentionWire, backAction
} from '../src/features/chat/r1123Model'
import { rChat23Strings, type RChat23Key } from '../src/core/i18n/extra/r1123Chat'
import { parseFormatted } from '../src/features/chat/formatting'
import { shouldSweep } from '../src/features/chat/round8Model'
import { DISAPPEAR_OPTIONS } from '../src/features/chat/chatPrefs'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }
const en = (k: RChat23Key) => rChat23Strings.en[k]
const DAY = 86_400

// ---- 13, 65: the timer menu is 24 hours, 7 days, 30 days, Off
assert.deepStrictEqual([...TIMER_CHOICES], [DAY, 7 * DAY, 30 * DAY, 0])
assert.deepStrictEqual(TIMER_CHOICES.map((s) => timerText(s, en)), ['24 hours', '7 days', '30 days', 'Off'])
assert.strictEqual(timerKey(90 * DAY), 'rc23.t.90d')
assert.strictEqual(timerText(90 * DAY, en), '90 days')
assert.strictEqual(timerText(3 * DAY, en), '3 days')
assert.strictEqual(timerText(2 * 3600, en), '2 hours')
assert.strictEqual(timerText(undefined, en), 'Off')
assert.deepStrictEqual(DISAPPEAR_OPTIONS.map((o) => o.seconds), [...TIMER_CHOICES], 'chatPrefs list matches the model')
ok('timer menu: 24 hours / 7 days / 30 days / Off; older values still readable')

// ---- 64–67: who changed it, on both phones
assert.strictEqual(timerEvent(0, DAY), 'on')
assert.strictEqual(timerEvent(undefined, DAY), 'on')
assert.strictEqual(timerEvent(DAY, 7 * DAY), 'changed')
assert.strictEqual(timerEvent(30 * DAY, 0), 'off')
assert.strictEqual(timerEvent(DAY, DAY), null)
assert.strictEqual(timerEvent(0, 0), null)
assert.strictEqual(fillLine(en(timerLineKey('on', true)), {}), 'You turned on disappearing messages.')
assert.strictEqual(fillLine(en(timerLineKey('on', false)), { name: 'Swetha' }), 'Swetha turned on disappearing messages.')
assert.strictEqual(fillLine(en(timerLineKey('changed', false)), { name: 'Neetha', time: timerText(7 * DAY, en) }), 'Neetha changed the disappearing message timer to 7 days.')
assert.strictEqual(fillLine(en(timerLineKey('changed', true)), { time: timerText(30 * DAY, en) }), 'You changed the disappearing message timer to 30 days.')
assert.strictEqual(fillLine(en(timerLineKey('off', true)), {}), 'You turned off disappearing messages.')
assert.strictEqual(fillLine(en(timerLineKey('off', false)), { name: 'Neetha' }), 'Neetha turned off disappearing messages.')
assert.ok(en(timerPreviewKey('on')).includes('{time}') && en(timerPreviewKey('off')).length > 0)
ok('system lines: "You turned on…" here, "<saved name> turned on / changed / turned off…" there')

const sys = timerSystem('u1', 0, DAY)
assert.deepStrictEqual(sys, { type: 'timer', on: true, by: 'u1', ttl: DAY, prev: 0 })
assert.ok(isTimerSystem(sys))
assert.ok(!isTimerSystem({ type: 'chatprivacy', on: true, by: 'x' }))
assert.ok(!isTimerSystem(undefined))
assert.deepStrictEqual(timerSystem('u2', 7 * DAY, -5), { type: 'timer', on: false, by: 'u2', ttl: 0, prev: 7 * DAY })
// The line itself never disappears (it has no timer), while timed messages do.
assert.strictEqual(shouldSweep({ sentAt: '2026-11-01T00:00:00Z', body: { kind: 'system' } as { ttlSeconds?: number } }, Date.parse('2027-01-01T00:00:00Z')), false)
assert.strictEqual(shouldSweep({ sentAt: '2026-11-22T00:00:00Z', body: { ttlSeconds: DAY } }, Date.parse('2026-11-23T00:00:01Z')), true)
assert.strictEqual(shouldSweep({ sentAt: '2026-11-22T00:00:00Z', body: { ttlSeconds: DAY } }, Date.parse('2026-11-22T23:59:59Z')), false)
ok('timer lines are recognised, never swept; 24-hour messages really expire after 24 hours')

// ---- 54–58: reply bar previews
assert.strictEqual(replyKindOf({ text: 'hi' }), 'text')
assert.strictEqual(replyKindOf({ mimeType: 'image/jpeg', transferId: 't' }), 'photo')
assert.strictEqual(replyKindOf({ mimeType: 'image/gif', transferId: 't' }), 'gif')
assert.strictEqual(replyKindOf({ mimeType: 'image/webp', transferId: 't', sticker: true }), 'sticker')
assert.strictEqual(replyKindOf({ mimeType: 'video/mp4', transferId: 't' }), 'video')
assert.strictEqual(replyKindOf({ mimeType: 'video/mp4', transferId: 't', videoNote: true }), 'videonote')
assert.strictEqual(replyKindOf({ mimeType: 'audio/mp4', transferId: 't', fileName: 'voice_1.m4a', waveform: [1, 2] }), 'voice')
assert.strictEqual(replyKindOf({ mimeType: 'audio/mpeg', transferId: 't', fileName: 'Song.mp3' }), 'audio')
assert.strictEqual(replyKindOf({ mimeType: 'application/pdf', transferId: 't', fileName: 'Offer Letter.pdf' }), 'pdf')
assert.strictEqual(replyKindOf({ mimeType: 'application/octet-stream', transferId: 't', fileName: 'scan.PDF' }), 'pdf')
assert.strictEqual(replyKindOf({ mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', transferId: 't', fileName: 'Report.docx' }), 'doc')
assert.strictEqual(replyKindOf({ mimeType: 'application/msword', transferId: 't', fileName: 'Old.doc' }), 'doc')
assert.strictEqual(replyKindOf({ mimeType: 'application/zip', transferId: 't', fileName: 'photos.zip' }), 'zip')
assert.strictEqual(replyKindOf({ mimeType: 'application/octet-stream', transferId: 't', fileName: 'backup.7z' }), 'zip')
assert.strictEqual(replyKindOf({ mimeType: 'application/vnd.ms-excel', transferId: 't', fileName: 'Budget.xls' }), 'sheet')
assert.strictEqual(replyKindOf({ mimeType: 'application/octet-stream', transferId: 't', fileName: 'app.apk' }), 'file')
assert.strictEqual(fileExt('Report.final.docx'), 'DOCX'); assert.strictEqual(fileExt('README'), ''); assert.strictEqual(fileExt('.hidden'), ''); assert.strictEqual(fileExt('a.'), '')
assert.ok(hasThumb('photo') && hasThumb('video') && hasThumb('gif') && !hasThumb('pdf') && !hasThumb('voice'))
assert.notStrictEqual(replyIcon('pdf'), replyIcon('zip')); assert.notStrictEqual(replyIcon('doc'), replyIcon('file'))
ok('reply kinds: photo / GIF / sticker / video / voice / PDF / DOC / ZIP / sheet / other file')

const photo = replyPreview({ mimeType: 'image/jpeg', transferId: 't' }, en, 'Attachment')
assert.deepStrictEqual([photo.kind, photo.label, photo.isFile], ['photo', 'Photo', false])
assert.strictEqual(replyQuoteText(photo), '📷 Photo')
const vid = replyPreview({ mimeType: 'video/mp4', transferId: 't', durationMs: 75_000, text: 'Goa!' }, en, 'Attachment')
assert.deepStrictEqual([vid.label, vid.durationMs, vid.caption], ['Video', 75_000, 'Goa!'])
assert.strictEqual(shortDuration(vid.durationMs!), '1:15')
assert.strictEqual(shortDuration(4_400), '0:04')
assert.strictEqual(replyQuoteText(vid), '🎥 Video · Goa!')
const pdf = replyPreview({ mimeType: 'application/pdf', transferId: 't', fileName: 'Offer Letter - Priya.pdf' }, en, 'Attachment')
assert.deepStrictEqual([pdf.label, pdf.ext, pdf.isFile], ['Offer Letter - Priya.pdf', 'PDF', true])
assert.strictEqual(replyQuoteText(pdf), '📄 Offer Letter - Priya.pdf')
const zip = replyPreview({ mimeType: 'application/zip', transferId: 't', fileName: 'site-backup.zip' }, en, 'Attachment')
assert.deepStrictEqual([zip.kind, zip.label, zip.ext], ['zip', 'site-backup.zip', 'ZIP'])
const noName = replyPreview({ mimeType: 'application/octet-stream', transferId: 't' }, en, 'Attachment')
assert.strictEqual(noName.label, 'File')
const txt = replyPreview({ text: 'hello there' }, en, 'hello there')
assert.deepStrictEqual([txt.kind, txt.label, replyQuoteText(txt)], ['text', 'hello there', 'hello there'])
ok('reply bar: "Photo", "Video" + 1:15, original PDF / DOC / ZIP file names with their extension; text unchanged')

// ---- 62, 63: status replies
assert.strictEqual(statusIdOfReply('status:abc-123'), 'abc-123')
assert.strictEqual(statusIdOfReply('m-1'), null)
assert.strictEqual(statusIdOfReply('status:'), null)
assert.strictEqual(statusIdOfReply(undefined), null)
assert.strictEqual(statusAuthorParam(true, 'rahul'), 'rahul')
assert.strictEqual(statusAuthorParam(false, 'rahul'), 'me')
assert.strictEqual(statusQuoteDetail('Status · Sunset at the beach'), 'Sunset at the beach')
assert.strictEqual(statusQuoteDetail('స్టేటస్ · ఫోటో'), 'ఫోటో')
assert.strictEqual(fillLine(en('rc23.status.of'), { name: 'Rahul K' }), 'Rahul K • Status')
ok('status reply: "Rahul K • Status"; tapping opens their status (or mine, when they replied to me)')

// ---- 81, 126: Message info buckets
const members = [{ userId: 'me', joinedAt: '2026-11-01T00:00:00Z' }, { userId: 'swetha', joinedAt: '2026-11-01T00:00:00Z' }, { userId: 'neetha', joinedAt: '2026-11-01T00:00:00Z' }, { userId: 'ravi', joinedAt: '2026-11-01T00:00:00Z' }, { userId: 'late', joinedAt: '2026-11-23T12:00:00Z' }]
const sentAt = '2026-11-23T10:00:00Z'
let b = messageInfoBuckets({ swetha: { state: 'delivered', at: '2026-11-23T10:00:05Z' } }, members, 'me', sentAt)
assert.deepStrictEqual(b.readBy, []); assert.deepStrictEqual(b.deliveredTo.map((x) => x.userId), ['swetha']); assert.deepStrictEqual(b.notDelivered, ['neetha', 'ravi'])
b = messageInfoBuckets({ swetha: { state: 'read', at: '2026-11-23T10:03:00Z' }, neetha: { state: 'delivered' } }, members, 'me', sentAt)
assert.deepStrictEqual(b.readBy.map((x) => x.userId), ['swetha']); assert.deepStrictEqual(b.deliveredTo.map((x) => x.userId), ['neetha']); assert.deepStrictEqual(b.notDelivered, ['ravi'])
b = messageInfoBuckets(undefined, members, 'me', sentAt)
assert.deepStrictEqual(b.notDelivered, ['swetha', 'neetha', 'ravi'])
b = messageInfoBuckets({ swetha: { state: 'read' } }, undefined, 'me', sentAt)
assert.deepStrictEqual(b.notDelivered, [])
ok('Message info: delivered → read moves the member to "Read by"; offline members are "Not delivered" (not people who joined later)')

// ---- 117: privacy refusal explained, block never revealed
assert.strictEqual(en(denialKey('SELECTED_ONLY')), 'You can’t message this person right now. This person allows messages only from selected contacts. You are not currently on their allowed contacts list.')
assert.strictEqual(denialKey('CONTACTS_ONLY'), 'rc23.deny.contacts')
assert.strictEqual(denialKey('UNAVAILABLE'), 'rc23.deny.generic')
assert.strictEqual(denialKey(undefined), 'rc23.deny.generic')
assert.strictEqual(privacyRefusal({ kind: 'COMMUNICATION_NOT_ALLOWED', details: { reason: 'SELECTED_ONLY' } }), 'SELECTED_ONLY')
assert.strictEqual(privacyRefusal({ kind: 'COMMUNICATION_NOT_ALLOWED' }), '')
assert.strictEqual(privacyRefusal({ kind: 'NETWORK' }), null)
assert.strictEqual(privacyRefusal(new Error('x')), null)
assert.strictEqual(privacyRefusal(null), null)
ok('refused messages explain the exact privacy setting (selected contacts only), generic otherwise')

// ---- 127: @mentions and @All
assert.ok(mentionsAll('@All please check') && mentionsAll('hi @all') && mentionsAll('ok @everyone') && mentionsAll('@ALL'))
assert.ok(!mentionsAll('@Allen are you there') && !mentionsAll('email@all.com') && !mentionsAll('all of you'))
assert.ok(allMatches('') && allMatches('a') && allMatches('Al') && allMatches('ev') && !allMatches('sw'))
assert.deepStrictEqual(highlightNames(['Swetha'], ['u2'], () => 'Neetha', false), ['Swetha', 'Neetha'])
assert.ok(highlightNames(undefined, undefined, () => '', true).includes('All'))
const segs = parseFormatted('@All meeting at 5, @Swetha bring slides', highlightNames(['Swetha'], [], () => '', true))
assert.deepStrictEqual(segs.filter((s) => s.mention).map((s) => s.text), ['@All', '@Swetha'])
assert.strictEqual(mentionOf({ mentions: ['me'] }, 'me'), 'me')
assert.strictEqual(mentionOf({ mentions: ['other'] }, 'me'), null)
assert.strictEqual(mentionOf({ mentionAll: true }, 'me'), 'all')
assert.deepStrictEqual(mentionWire({ mentions: ['a', 'a', 'b'], mentionAll: false }), { mentions: ['a', 'b'] })
assert.deepStrictEqual(mentionWire({ mentionAll: true }), { mentionAll: true })
assert.deepStrictEqual(mentionWire(undefined), {})
assert.strictEqual(en('rc23.mention.you').replace('{name}', 'Swetha'), 'Swetha mentioned you')
ok('@All (and @everyone) detected as a word; @mentions highlighted; only mentioned ids go to the server')

// ---- 52: back from a chat pops it (Locked chats list stays)
assert.strictEqual(backAction(true), 'pop')
assert.strictEqual(backAction(false), 'system')
ok('back from a chat returns to the screen under it')

// ---- strings: exact tester wording; te / ta / hi complete and translated
assert.strictEqual(en('rc23.line.youOn'), 'You turned on disappearing messages.')
assert.strictEqual(en('rc23.line.youOff'), 'You turned off disappearing messages.')
for (const lang of ['te', 'ta', 'hi'] as const) {
  const keys = Object.keys(rChat23Strings.en) as RChat23Key[]
  assert.deepStrictEqual(Object.keys(rChat23Strings[lang]).sort(), [...keys].sort(), `${lang} has every key`)
  let same = 0
  for (const k of keys) {
    const v = rChat23Strings[lang][k]
    assert.ok(v && v.trim().length > 0, `${lang} ${k} empty`)
    for (const ph of ['{name}', '{time}', '{n}']) if (rChat23Strings.en[k].includes(ph)) assert.ok(v.includes(ph), `${lang} ${k} keeps ${ph}`)
    if (v === rChat23Strings.en[k]) same++
  }
  assert.ok(same <= 3, `${lang}: ${same} strings left in English`)
}
ok('tester wording exact; te / ta / hi complete, placeholders kept, really translated')

console.log(`\nr1123-chat: ${n} checks passed`)

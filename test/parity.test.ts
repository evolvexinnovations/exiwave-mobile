import './setup'
import assert from 'node:assert'
import { parseFormatted, plainText, findUrls, activeMentionQuery, insertMention, mentionsInText, nextForwardScore, isForwardedMany, searchMessages } from '../src/features/chat/formatting'
import * as F from '../src/features/chat/formatting'
import * as L from '../src/features/chat/languages'
import * as W from '../src/features/chat/voiceWave'
import * as LL from '../src/features/chat/liveLocationModel'
import * as P from '../src/features/transfer/chatPackage'
import nacl from 'tweetnacl'
import { compareKeys, keySetFingerprint, useKeyWatch, verifyQrValue, verifyQrMatches } from '../src/features/chat/keyWatch'
import { useChatExtras, splitArchived } from '../src/features/chat/chatExtras'
import { parseLinkMeta } from '../src/features/chat/linkPreview'
import { parityStrings } from '../src/core/i18n/extra/parity'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }
const styled = (s: string) => parseFormatted(s).map((x) => `${x.bold ? 'B' : ''}${x.italic ? 'I' : ''}${x.strike ? 'S' : ''}${x.mono ? 'M' : ''}${x.url ? 'U' : ''}[${x.text}]`).join('')

// ---- formatting (WhatsApp rules)
assert.strictEqual(styled('hello *world*'), '[hello ]B[world]'); ok('*bold*')
assert.strictEqual(styled('_hi_ ~no~ `x`'), 'I[hi][ ]S[no][ ]M[x]'); ok('_italic_ ~strike~ `code`')
assert.strictEqual(styled('```a *b* c```'), 'M[a *b* c]'); ok('```monospace``` keeps markers inside')
assert.strictEqual(styled('*_both_*'), 'BI[both]'); ok('nested bold + italic')
assert.strictEqual(styled('2*3*4'), '[2*3*4]'); ok('maths stays plain (marker inside a word)')
assert.strictEqual(styled('snake_case_name'), '[snake_case_name]'); ok('snake_case stays plain')
assert.strictEqual(styled('* not bold *'), '[* not bold *]'); ok('spaces inside the markers → plain')
assert.strictEqual(styled('*open only'), '[*open only]'); ok('unclosed marker → plain')
assert.strictEqual(plainText('Pay *now* or _later_'), 'Pay now or later'); ok('plainText strips markers for previews')

// ---- links
assert.deepStrictEqual(findUrls('see https://exiwave.org/a?b=1, and www.example.com.'), ['https://exiwave.org/a?b=1', 'https://www.example.com']); ok('URLs found, trailing punctuation trimmed, www gets https')
assert.strictEqual(styled('go to https://x.io/*a*_b_ now'), '[go to ]U[https://x.io/*a*_b_][ now]'); ok('no formatting inside a link')
assert.deepStrictEqual(findUrls('no links here'), []); ok('no false links')

// ---- mentions
const segs = parseFormatted('hi @Ravi Kumar and @Sita!', ['Ravi Kumar', 'Sita'])
assert.deepStrictEqual(segs.filter((s) => s.mention).map((s) => s.text), ['@Ravi Kumar', '@Sita']); ok('@mentions highlighted (longest name first)')
assert.deepStrictEqual(activeMentionQuery('hello @ra', 9), { start: 6, query: 'ra' }); ok('typing "@ra" opens suggestions')
assert.strictEqual(activeMentionQuery('mail a@b.com', 12), null); ok('emails are not mentions')
const ins = insertMention('hello @ra', 6, 9, 'Ravi Kumar')
assert.deepStrictEqual(ins, { text: 'hello @Ravi Kumar ', caret: 18 }); ok('picking inserts "@Full Name " and moves the caret')
assert.deepStrictEqual(mentionsInText('hi @Ravi', [{ userId: 'u1', name: 'Ravi' }, { userId: 'u2', name: 'Sita' }]), ['u1']); ok('only mentions still in the text are sent')

// ---- forwarding
assert.strictEqual(nextForwardScore({}), 1); assert.strictEqual(nextForwardScore({ forwarded: true }), 2); assert.strictEqual(nextForwardScore({ forwarded: true, forwardScore: 4 }), 5); ok('forward score counts hops')
assert.strictEqual(isForwardedMany({ forwardScore: 4 }), false); assert.strictEqual(isForwardedMany({ forwardScore: 5 }), true); ok('"Forwarded many times" from 5 hops')

// ---- in-chat search
const msgs = [{ id: 'a', body: { text: 'Lunch at noon' } }, { id: 'b', body: { text: 'ok' } }, { id: 'c', deleted: true, body: { text: 'lunch?' } }, { id: 'd', body: { fileName: 'Lunch-menu.pdf' } }]
assert.deepStrictEqual(searchMessages(msgs, 'LUNCH'), ['a', 'd']); ok('search: case-insensitive, file names, skips deleted')

// ---- security code change
const known = { d1: 'K1', d2: 'K2' }
assert.strictEqual(compareKeys(undefined, [{ deviceId: 'd1', identityKey: 'K1' }]), 'first'); ok('first sight is trusted (no warning)')
assert.strictEqual(compareKeys(known, [{ deviceId: 'd1', identityKey: 'K1' }, { deviceId: 'd2', identityKey: 'K2' }]), 'same'); ok('same keys → nothing')
assert.strictEqual(compareKeys(known, [{ deviceId: 'd1', identityKey: 'K1' }, { deviceId: 'd2', identityKey: 'K2' }, { deviceId: 'd3', identityKey: 'K3' }]), 'added'); ok('a newly linked device is not a change')
assert.strictEqual(compareKeys(known, [{ deviceId: 'd1', identityKey: 'KX' }]), 'changed'); ok('same device, new key → changed')
assert.strictEqual(compareKeys(known, [{ deviceId: 'd9', identityKey: 'K9' }]), 'changed'); ok('reinstall (all known keys gone) → changed')
assert.strictEqual(compareKeys(known, [{ deviceId: 'd1', identityKey: 'K1' }]), 'same'); ok('a device removed → not a warning')
const kw = useKeyWatch.getState()
kw.observe('bob', [{ deviceId: 'd1', identityKey: 'K1' }])
kw.markVerified('bob', [{ deviceId: 'd1', identityKey: 'K1' }])
assert.ok(useKeyWatch.getState().verified.bob); assert.ok(!useKeyWatch.getState().changedAt.bob)
useKeyWatch.getState().observe('bob', [{ deviceId: 'd1', identityKey: 'K2' }])
assert.ok(useKeyWatch.getState().changedAt.bob, 'notice raised'); assert.ok(!useKeyWatch.getState().verified.bob, 'verified mark removed'); ok('key change raises the notice and clears "verified"')
useKeyWatch.getState().dismiss('bob'); assert.ok(!useKeyWatch.getState().changedAt.bob); ok('notice can be dismissed')
assert.strictEqual(keySetFingerprint([{ deviceId: 'b', identityKey: 'Y' }, { deviceId: 'a', identityKey: 'X' }]), 'X|Y'); ok('fingerprint is order-independent')
const num = '12345 67890 11111'
assert.strictEqual(verifyQrMatches(verifyQrValue(num), num), true); assert.strictEqual(verifyQrMatches(verifyQrValue('99999'), num), false); assert.strictEqual(verifyQrMatches('exiwave-link:x:y', num), null); ok('verify QR: match / mismatch / not ours')

// ---- archive, unread mark, drafts, stars
const ex = useChatExtras.getState()
ex.toggleArchive('direct:a'); ex.markUnread('direct:b'); ex.setDraft('direct:c', 'half typed'); ex.toggleStar('direct:a', 'm1'); ex.toggleStar('direct:a', 'm2')
let st = useChatExtras.getState()
assert.deepStrictEqual(st.archived, ['direct:a']); assert.deepStrictEqual(st.markedUnread, ['direct:b']); assert.strictEqual(st.drafts['direct:c'], 'half typed'); assert.deepStrictEqual(st.starred['direct:a'], ['m2', 'm1']); ok('archive / mark unread / draft / star stored')
const split = splitArchived([{ key: 'direct:a' }, { key: 'direct:b' }], st.archived)
assert.deepStrictEqual(split.main.map((c) => c.key), ['direct:b']); assert.deepStrictEqual(split.archived.map((c) => c.key), ['direct:a']); ok('archived chats leave the main list')
ex.setDraft('direct:c', '   '); ex.clearUnreadMark('direct:b'); ex.unstarAll('direct:a', ['m1', 'm2'])
st = useChatExtras.getState()
assert.strictEqual(st.drafts['direct:c'], undefined); assert.deepStrictEqual(st.markedUnread, []); assert.strictEqual(st.starred['direct:a'], undefined); ok('empty draft cleared, unread mark cleared on open, unstar all')
ex.forget('direct:a'); assert.deepStrictEqual(useChatExtras.getState().archived, []); ok('deleting a chat forgets its extras')

// ---- link previews (sender side)
const html = '<html><head><title>Fallback</title><meta property="og:title" content="ExiWave &amp; friends"><meta name="description" content="Private chat"><meta property="og:site_name" content="ExiWave"></head></html>'
assert.deepStrictEqual(parseLinkMeta(html, 'https://exiwave.org'), { url: 'https://exiwave.org', title: 'ExiWave & friends', description: 'Private chat', site: 'ExiWave' }); ok('link preview from og tags')
assert.deepStrictEqual(parseLinkMeta('<title>Only title</title>', 'https://www.a.com/x'), { url: 'https://www.a.com/x', title: 'Only title', site: 'a.com' }); ok('falls back to <title> and host name')
assert.strictEqual(parseLinkMeta('<p>nothing</p>', 'https://a.com'), null); ok('no metadata → no preview')

// ---- every new string translated
for (const lang of ['te', 'ta', 'hi'] as const) {
  const missing = Object.keys(parityStrings.en).filter((k) => !(parityStrings[lang] as Record<string, string>)[k])
  assert.deepStrictEqual(missing, [], `${lang} missing ${missing.join(', ')}`)
}
ok('Telugu, Tamil and Hindi have every new string')

console.log(`whatsapp parity: ${n} checks passed`)

// ---- round 3–4: media rules, export, invite links, broadcasts, view once, muted status
import { autoDownloadAllowed, photoTarget, mediaKindOf } from '../src/features/chat/mediaPrefs'
import { chatToText } from '../src/features/chat/formatting'
import { inviteTokenFrom } from '../src/features/chat/formatting'
import { useBroadcasts } from '../src/features/chat/broadcasts'
;(() => {
  const rules = { wifi: { photos: true, videos: true, docs: true }, cellular: { photos: true, videos: false, docs: false } }
  assert.strictEqual(autoDownloadAllowed('videos', 'cellular', rules), false); assert.strictEqual(autoDownloadAllowed('videos', 'wifi', rules), true)
  assert.strictEqual(autoDownloadAllowed('audio', 'cellular', { ...rules, cellular: { photos: false, videos: false, docs: false } }), true); ok('auto-download: per network, voice always')
  assert.strictEqual(mediaKindOf('image/jpeg'), 'photos'); assert.strictEqual(mediaKindOf('application/pdf'), 'docs'); ok('media kinds')
  assert.ok(photoTarget('hd').maxSide > photoTarget('standard').maxSide && photoTarget('hd').compress > photoTarget('standard').compress); ok('HD keeps more pixels and quality than Standard')
  const txt = chatToText('Ravi', [
    { sentAt: '2026-10-30T03:45:00.000Z', fromMe: true, senderId: 'me', body: { text: 'Hi *there*' } },
    { sentAt: '2026-10-30T03:46:00.000Z', fromMe: false, senderId: 'r', body: { transferId: 't', fileName: 'trip.jpg', mimeType: 'image/jpeg' } },
    { sentAt: '2026-10-30T03:47:00.000Z', fromMe: false, senderId: 'r', deleted: true, body: {} }
  ], (m) => (m.fromMe ? 'You' : 'Ravi'), { deleted: 'This message was deleted', media: 'Attachment' })
  assert.ok(txt.startsWith('Ravi\n\n')); assert.ok(/\] You: Hi there$/m.test(txt)); assert.ok(txt.includes('Ravi: <Attachment: trip.jpg>')); assert.ok(txt.includes('Ravi: This message was deleted')); ok('export chat: WhatsApp-style lines, formatting stripped, media named')
  const tok = 'AbCdEfGhIjKlMnOpQrStUvWx'
  assert.strictEqual(inviteTokenFrom(`Join my group: https://www.exiwave.org/g/${tok}`), tok)
  assert.strictEqual(inviteTokenFrom(`exiwave://join/${tok}`), tok); assert.strictEqual(inviteTokenFrom(tok), tok); assert.strictEqual(inviteTokenFrom('hello there'), null); ok('invite link token from pasted text / QR / bare token')
  const bc = useBroadcasts.getState(); const id = bc.create(' Family ', ['a', 'b', 'a'])
  let l = useBroadcasts.getState().lists.find((x) => x.id === id)!
  assert.strictEqual(l.name, 'Family'); assert.deepStrictEqual(l.userIds, ['a', 'b'])
  useBroadcasts.getState().recordSent(id, 'Diwali wishes', 2); l = useBroadcasts.getState().lists.find((x) => x.id === id)!
  assert.strictEqual(l.sent[0].to, 2); useBroadcasts.getState().remove(id); assert.strictEqual(useBroadcasts.getState().lists.length, 0); ok('broadcast lists: dedupe, history, delete')
  const ex2 = useChatExtras.getState(); ex2.markViewedOnce('vo1'); ex2.markViewedOnce('vo1'); assert.deepStrictEqual(useChatExtras.getState().viewedOnce, ['vo1']); ok('view once: opened once, remembered')
  ex2.toggleMuteStatus('u9'); assert.deepStrictEqual(useChatExtras.getState().mutedStatus, ['u9']); ex2.toggleMuteStatus('u9'); assert.deepStrictEqual(useChatExtras.getState().mutedStatus, []); ok('mute / unmute status')
  // ---- round 5: call links, usernames, channels
  {
    const { callTokenFrom, usernameIssue, normalizeUsername, topReactions, compactCount } = F
    const ct = 'Zx9_Zx9-Zx9_Zx9-Zx9_Zx9-'
    assert.strictEqual(callTokenFrom(`Join my call: https://exiwave.org/call/${ct}`), ct)
    assert.strictEqual(callTokenFrom(`exiwave://call/${ct}`), ct); assert.strictEqual(callTokenFrom('short'), null); ok('call link token from link / deep link')
    assert.strictEqual(normalizeUsername('  @Asha.K '), 'asha.k')
    assert.strictEqual(usernameIssue('ab'), 'length'); assert.strictEqual(usernameIssue('ab-c'), 'chars'); assert.strictEqual(usernameIssue('12345'), 'letter')
    assert.strictEqual(usernameIssue('.asha'), 'edges'); assert.strictEqual(usernameIssue('asha_'), 'edges'); assert.strictEqual(usernameIssue('as..ha'), 'edges'); assert.strictEqual(usernameIssue('asha.k_99'), null); ok('username rules match the server')
    const tr = topReactions({ '👍': 4, '❤️': 9, '😂': 0, '🙏': 1, '😮': 2 })
    assert.deepStrictEqual(tr.emojis, ['❤️', '👍', '😮']); assert.strictEqual(tr.total, 16); ok('channel reactions: biggest first, total')
    assert.strictEqual(compactCount(999), '999'); assert.strictEqual(compactCount(1200), '1.2K'); assert.strictEqual(compactCount(45_000), '45K'); assert.strictEqual(compactCount(2_000_000), '2M'); ok('follower counts: 1.2K / 45K / 2M')
  }
  // ---- rounds 6–7
  {
    assert.deepStrictEqual(L.normalizeLanguages(['EN', 'te', 'en', 'xx-1', 7, 'hi', 'ta', 'es', 'fr']), ['en', 'te', 'hi', 'ta', 'es'])
    assert.deepStrictEqual(L.toggleLanguage(['en', 'te', 'hi', 'ta', 'es'], 'fr'), ['en', 'te', 'hi', 'ta', 'es'])
    assert.deepStrictEqual(L.toggleLanguage(['en', 'te'], 'te'), ['en'])
    assert.deepStrictEqual(L.languageLabel('es'), { badge: 'ES', name: 'Spanish' }); ok('profile languages: clean, max 5, labels')
    assert.strictEqual(W.dbToLevel(-80), 0); assert.strictEqual(W.dbToLevel(0), 1); assert.ok(W.dbToLevel(-20) > W.dbToLevel(-40))
    const packed = W.packWaveform(Array.from({ length: 100 }, (_, i) => (i % 10) / 9))
    assert.strictEqual(packed.length, 28); assert.ok(packed.every((x) => Number.isInteger(x) && x >= 0 && x <= 31))
    assert.strictEqual(W.unpackWaveform([1, 2]), null); assert.strictEqual(W.unpackWaveform(packed)!.length, 28)
    assert.strictEqual(W.holdGesture(-120, -90), 'cancel'); assert.strictEqual(W.holdGesture(0, -80), 'lock'); assert.strictEqual(W.holdGesture(-20, -20), null); ok('voice notes: levels, 28-bar waveform, lock/cancel gestures')
    const loc = { lat: 17.4, lng: 78.5, live: { until: new Date(Date.now() + 60_000).toISOString(), seq: 0 } as const }
    const moved = LL.applyLiveUpdate(loc, { lat: 17.41, lng: 78.51, seq: 1, at: 'x' })
    assert.strictEqual(moved.lat, 17.41)
    assert.strictEqual(LL.applyLiveUpdate(moved, { lat: 1, lng: 1, seq: 1, at: 'y' }).lat, 17.41)
    const stopped = LL.applyLiveUpdate(moved, { lat: 0, lng: 0, seq: 2, at: 'z', stopped: true })
    assert.strictEqual(LL.liveState(stopped, Date.now()), 'ended'); assert.strictEqual(LL.liveState(moved, Date.now()), 'live')
    assert.strictEqual(LL.applyLiveUpdate(stopped, { lat: 5, lng: 5, seq: 9, at: 'w' }).lat, 17.41)
    assert.ok(Math.abs(LL.distanceM({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }) - 111195) < 200)
    assert.strictEqual(LL.shouldSend({ lat: 0, lng: 0, at: 0 }, { lat: 0.001, lng: 0 }, 5_000), false)
    assert.strictEqual(LL.shouldSend({ lat: 0, lng: 0, at: 0 }, { lat: 0.001, lng: 0 }, 20_000), true)
    assert.strictEqual(LL.shouldSend({ lat: 0, lng: 0, at: 0 }, { lat: 0, lng: 0 }, 20_000), false); ok('live location: newer updates only, stop is final, throttled sending')
    const key = nacl.randomBytes(32)
    const plain = P.packChats({ v: 1, userId: 'u1', createdAt: 'now', messages: ['{"id":"a"}'], stores: { k: 'v' }, media: [{ name: 'm1', size: 3 }, { name: 'm2', size: 2 }] }, [new Uint8Array([1, 2, 3]), new Uint8Array([9, 8])])
    const back = P.unpackChats(P.openPackage(P.sealPackage(plain, key), key))
    assert.strictEqual(back.header.userId, 'u1'); assert.deepStrictEqual([...back.media[0].bytes], [1, 2, 3]); assert.deepStrictEqual([...back.media[1].bytes], [9, 8])
    assert.throws(() => P.openPackage(P.sealPackage(plain, key), nacl.randomBytes(32)))
    const qr = P.transferQr('123456', key); const pq = P.parseTransferQr(qr)!
    assert.strictEqual(pq.code, '123456'); assert.deepStrictEqual([...pq.key], [...key]); assert.strictEqual(P.parseTransferQr('exiwave-transfer:12:abc'), null); ok('chat transfer: package round-trip, wrong key rejected, QR carries code + key')
  }
  console.log(`whatsapp parity (rounds 3–7): ${n} checks total`)
})()

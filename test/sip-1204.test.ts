import './setup'
import assert from 'node:assert'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { sha256, hmacSha256, utf8, toHex, b64urlEncode, b64urlDecode } from '../src/features/security/sha256'
import { normaliseForFingerprint, fingerprintOf, extractLinks, normaliseHost, normaliseUrl, linkHashes, matchingHashes, findSensitive, verhoeff, scamSignals, riskAtLeast, sensitiveWarning } from '../src/features/security/sipModel'
import { reportEvidence, evidenceText } from '../src/features/security/reportEvidence'
import { s4Strings } from '../src/core/i18n/extra/sip1204'

// EXI-SIP on the phone (4 Dec): hashes match Node's crypto and the server's rules; warnings fire on the right text only.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

// ── SHA-256 / HMAC agree with Node ──
for (const s of ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'a'.repeat(1000), 'నమస్తే ExiWave 🎉']) {
  assert.strictEqual(toHex(sha256(utf8(s))), crypto.createHash('sha256').update(s, 'utf8').digest('hex'), `sha256 of ${s.length}`)
}
for (const [k, m] of [['key', 'The quick brown fox'], ['k'.repeat(100), 'long key'], ['', 'empty key']] as const) {
  assert.strictEqual(toHex(hmacSha256(utf8(k), utf8(m))), crypto.createHmac('sha256', k).update(m).digest('hex'))
}
ok('SHA-256 and HMAC-SHA256 match Node for short, block-edge, long and non-Latin input')

{
  const raw = crypto.randomBytes(32)
  const enc = b64urlEncode(raw)
  assert.strictEqual(enc, raw.toString('base64url'))
  assert.deepStrictEqual(Buffer.from(b64urlDecode(enc)), raw)
  assert.deepStrictEqual(Buffer.from(b64urlDecode(raw.toString('base64'))), raw, 'accepts standard base64 too')
  ok('base64url round trip')
}

// ── fingerprints: same words → same fingerprint; the server's formula ──
{
  const key = crypto.randomBytes(32).toString('base64url')
  const a = fingerprintOf(key, 'Free  iPhone\nGIVEAWAY  today!')
  const b = fingerprintOf(key, ' free iphone giveaway today! ')
  assert.ok(a && a === b)
  assert.notStrictEqual(a, fingerprintOf(key, 'Free iPhone giveaway tomorrow!'))
  assert.notStrictEqual(a, fingerprintOf(crypto.randomBytes(32).toString('base64url'), 'Free iPhone giveaway today!'), 'monthly key changes it')
  const expect = crypto.createHmac('sha256', Buffer.from(key, 'base64url')).update(normaliseForFingerprint('free iphone giveaway today!'), 'utf8').digest('base64url')
  assert.strictEqual(a, expect)
  assert.match(a!, /^[A-Za-z0-9_-]{43}$/, 'what the server accepts')
  assert.strictEqual(fingerprintOf(key, 'hi'), null, 'too short to count')
  assert.strictEqual(fingerprintOf('', 'some long text here'), null)
  ok('forward fingerprint = base64url(HMAC(monthKey, normalised text)); whitespace/case-insensitive; never the text')
}

// ── links: same normalisation as the server (UrlReputationService) ──
{
  assert.strictEqual(normaliseUrl('HTTPS://WWW.Example.com:443/Login/?x=1#top'), 'example.com/Login')
  assert.strictEqual(normaliseUrl('example.com/login'), 'example.com/login')
  assert.strictEqual(normaliseHost('http://sub.Example.COM./a'), 'sub.example.com')
  assert.strictEqual(normaliseHost('https://user:pw@bank.example.com/x'), 'bank.example.com')
  assert.strictEqual(normaliseHost('javascript:alert(1)'), null)
  assert.strictEqual(normaliseHost('ftp://example.com'), null)
  assert.strictEqual(normaliseHost('localhost'), null)
  assert.deepStrictEqual(extractLinks('see https://a.example/x, and www.b.example. ok http://a.example/x'), ['https://a.example/x', 'www.b.example', 'http://a.example/x'])
  assert.deepStrictEqual(extractLinks('no links here'), [])
  const h = linkHashes('https://www.evil.example/login?id=1')!
  assert.strictEqual(h.hostHash, crypto.createHash('sha256').update('evil.example').digest('hex'))
  assert.strictEqual(h.urlHash, crypto.createHash('sha256').update('evil.example/login').digest('hex'))
  assert.deepStrictEqual(matchingHashes([h], new Set([h.hostHash.slice(0, 8)])), [h.hostHash], 'only matching hashes are sent')
  assert.deepStrictEqual(matchingHashes([h], new Set(['00000000'])), [])
  ok('links: server-identical normalisation; only hashes whose 8-char prefix is listed leave the phone')
}

// ── sensitive information ──
{
  assert.deepStrictEqual(findSensitive('my card 4111 1111 1111 1111 exp 12/29'), ['CARD'])
  assert.deepStrictEqual(findSensitive('order 4111 1111 1111 1112'), [], 'fails Luhn')
  assert.ok(verhoeff('234123412346'))
  assert.deepStrictEqual(findSensitive('aadhaar 2341 2341 2346'), ['AADHAAR'])
  assert.deepStrictEqual(findSensitive('aadhaar 2341 2341 2345'), [], 'wrong check digit')
  assert.deepStrictEqual(findSensitive('Your OTP is 482913'), ['OTP'])
  assert.deepStrictEqual(findSensitive('UPI PIN 1234'), ['OTP'])
  assert.deepStrictEqual(findSensitive('password: hunter22'), ['PASSWORD'])
  assert.deepStrictEqual(findSensitive('see you at 5, call 9876543210'), [])
  assert.deepStrictEqual(findSensitive('the meeting is at 10:30 in room 4'), [])
  assert.deepStrictEqual(sensitiveWarning('Your OTP is 482913', false), null, 'switched off by policy')
  assert.deepStrictEqual(sensitiveWarning('hello', true), null)
  ok('sensitive info: Luhn cards, Verhoeff Aadhaar, OTP/PIN and passwords; phone numbers and times are not flagged')
}

// ── scam wording ──
{
  assert.ok(scamSignals('Dear customer your KYC will expire today, update now').includes('KYC_THREAT'))
  assert.ok(scamSignals('Please share the OTP you received').includes('ASKS_OTP'))
  assert.ok(scamSignals('Congratulations! You have won the KBC lottery').includes('PRIZE'))
  assert.ok(scamSignals('Your electricity will be disconnected tonight at 9.30').includes('BILL_THREAT'))
  assert.ok(scamSignals('Part time job, earn 5000 daily from home').includes('JOB_SCAM'))
  assert.deepStrictEqual(scamSignals('Shall we meet for lunch tomorrow?'), [])
  assert.deepStrictEqual(scamSignals('I updated the doc, take a look'), [])
  assert.ok(riskAtLeast('HIGH', 'MEDIUM') && !riskAtLeast('LOW', 'MEDIUM') && !riskAtLeast(undefined, 'MEDIUM'))
  ok('scam wording found in typical lures, not in ordinary chat')
}

// ── report evidence: only the reported person's last 5 texts, newest last, within 4,000 characters ──
{
  const msgs = [
    ...Array.from({ length: 8 }, (_, i) => ({ fromMe: false, senderId: 'bad', sentAt: `2026-12-04T10:0${i}:00Z`, body: { text: `msg ${i}` } })),
    { fromMe: true, senderId: 'me', sentAt: '2026-12-04T10:09:00Z', body: { text: 'my reply' } },
    { fromMe: false, senderId: 'bad', sentAt: '2026-12-04T10:10:00Z', deleted: true, body: { text: 'deleted one' } },
  ]
  const ev = reportEvidence(msgs, 'bad')
  assert.strictEqual(ev.length, 5)
  assert.ok(ev[0].endsWith('msg 3') && ev[4].endsWith('msg 7'))
  assert.ok(!ev.join().includes('my reply') && !ev.join().includes('deleted one'))
  assert.strictEqual(evidenceText(['a'.repeat(3000), 'b'.repeat(3000)]).length, 3000)
  ok('report evidence: the reported person’s last 5 messages only, never my own, within the server limit')
}

// ── wiring ──
{
  const chat = read('src/app/chat/[id].tsx')
  assert.ok(chat.includes('<SipNotes text={msg.body.text}') && chat.includes('fromContact={item.fromMe || contactsById.has(item.senderId) || item.senderId === OFFICIAL_ACCOUNT_ID}'))
  assert.ok(chat.includes('await confirmSensitive(value)'))
  assert.ok(chat.includes('<SenderRiskBanner userId={id}'))
  assert.ok(chat.includes('evidence={reportOpen && !isGroup ? reportEvidence(messages, id!) : undefined}'))
  const sheet = read('src/features/chat/ReportSheet.tsx')
  assert.ok(sheet.includes('useState(false)   // consent is opt-in') && sheet.includes('sipApi.evidence(r.id'))
  const fwd = read('src/features/chat/forwardTrace.ts')
  assert.ok(fwd.includes('forwardFingerprint(msg.body.text)') && fwd.includes('if (isForwardRefusal(e)) throw new ForwardRefused(e as ApiError)'))
  assert.ok(!/text:\s*msg\.body\.text/.test(fwd), 'the forward request never carries the text')
  assert.ok(read('src/features/settings/SettingsSections.tsx').includes("'/settings/security-center'"))
  ok('chat shows notes/banners, checks before sending, reports can include messages, forwards send only a fingerprint')
}

// ── translations complete ──
{
  const keys = Object.keys(s4Strings.en)
  for (const l of ['te', 'ta', 'hi'] as const) for (const k of keys) assert.ok((s4Strings[l] as Record<string, string>)[k], `${l}:${k}`)
  ok(`${keys.length} strings in en/te/ta/hi`)
}

console.log(`sip-1204: ${n} checks passed`)

import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { verifyProblems, verifyBody, verifyStatus, type VerifyForm } from '../src/features/channels/channelAdminModel'
import { validScheduleTime, schedulePresets, reconcilePlan, scheduledFor, SCHEDULE_MAX_MS, type LocalScheduled } from '../src/features/chat/scheduledModel'
import { formProblems, websiteOk } from '../src/features/communities/communityModel'
import { validationLines, errorMessage, ApiError } from '../src/shared/errors'
import { channelAdminStrings } from '../src/core/i18n/extra/channelAdmin1203'
import { scheduledStrings } from '../src/core/i18n/extra/scheduled1203'
import { community1130Strings } from '../src/core/i18n/extra/community1130'
import type { ScheduledView } from '../src/modules/scheduled'

// Owner's requests, 3 Dec (afternoon): circle form fields, who can create groups in a circle, channel followers
// and verification, scheduled messages.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

// ── circle form: only the name is required; photo/cover/description are optional; website forgiving ──
const blank = { name: '', description: '', website: '' } as Parameters<typeof formProblems>[0]
assert.deepStrictEqual(formProblems(blank), ['name'])
assert.deepStrictEqual(formProblems({ ...blank, name: 'Ravi Builders' }), [])
for (const w of ['example.com', 'www.example.co.in', 'https://shop.example.org/path?q=1', 'http://example.com:8080', 'xn--h2brj9c.xn--h2brj9c', 'भारत.भारत', 'example.com.'])
  assert.ok(websiteOk(w), 'website ok: ' + w)
for (const w of ['example', 'javascript:alert(1)', 'ftp://example.com', 'exa mple.com', 'http://-bad.com', 'data:text/html,x'])
  assert.ok(!websiteOk(w), 'website bad: ' + w)
assert.deepStrictEqual(formProblems({ ...blank, name: 'X', website: 'nope' }), ['website'])
ok('circle form: name only required, website check matches the server')

// The server's "Some fields are invalid." now says which ones.
assert.deepStrictEqual(validationLines({ website: 'bad', name: 'too long' }), ['• name: too long', '• website: bad'])
assert.deepStrictEqual(validationLines(undefined), [])
assert.strictEqual(validationLines({ a: '1', b: '2', c: '3', d: '4', e: '5', f: '6' }).length, 5)
const ve = new ApiError('Some fields are invalid.', 'VALIDATION', 'VALIDATION_FAILED', 400, null)
;(ve as unknown as { details: Record<string, string> }).details = { kind: 'must not be null' }
assert.strictEqual(errorMessage(ve), 'Some fields are invalid.\n• kind: must not be null')
ok('validation errors list the rejected fields')

// The create call sends kind (older servers required it).
// 21 Dec: the Family / Friends tiles pass a kind; anything else is still OTHER.
assert.match(read('src/app/(tabs)/circles.tsx'), /const kind: CircleKind = params\.kind === 'FAMILY' \|\| params\.kind === 'FRIENDS' \? params\.kind : 'OTHER'/)
assert.match(read('src/app/(tabs)/circles.tsx'), /circlesApi\.create\(\{ \.\.\.r\.details, kind \}\)/)
ok('circle create sends kind')

// ── who can create groups in a circle ──
const circleScreen = read('src/app/circle/[id].tsx')
assert.match(circleScreen, /const mayCreate = circle\.canCreateGroups \?\? admin/)
assert.match(circleScreen, /groupCreatePolicy/)
for (const l of ['en', 'te', 'ta', 'hi'] as const) for (const k of ['cm.gp.title', 'cm.gp.ADMINS', 'cm.gp.MODERATORS', 'cm.gp.MEMBERS', 'cm.optional'])
  assert.ok((community1130Strings as Record<string, Record<string, string>>)[l][k], `${l} ${k}`)
ok('circle screen uses the server\'s canCreateGroups; policy picker strings in 4 languages')

// ── channel verification form ──
const f = (p: Partial<VerifyForm>): VerifyForm => ({ orgName: '', category: null, website: '', officialEmail: '', note: '', ...p })
assert.deepStrictEqual(verifyProblems(f({})), ['needOrg', 'needCategory', 'needContact'])
assert.deepStrictEqual(verifyProblems(f({ orgName: 'Telangana Govt', category: 'GOVERNMENT', website: 'telangana.gov.in' })), [])
assert.deepStrictEqual(verifyProblems(f({ orgName: 'A', category: 'MEDIA', officialEmail: 'desk@news.in' })), [])
assert.deepStrictEqual(verifyProblems(f({ orgName: 'A', category: 'MEDIA', officialEmail: 'not-an-email' })), ['badEmail'])
assert.deepStrictEqual(verifyProblems(f({ orgName: 'A', category: 'MEDIA', officialEmail: 'a@b.c' })), ['badEmail'], 'ending must be 2+ like the server')
assert.deepStrictEqual(verifyProblems(f({ orgName: 'A', category: 'MEDIA', website: 'javascript:alert(1)' })), ['badWebsite'])
assert.deepStrictEqual(verifyProblems(f({ orgName: '   ', category: 'OTHER', website: 'a.com' })), ['needOrg'])
assert.deepStrictEqual(verifyProblems(f({ orgName: 'x'.repeat(121), category: 'OTHER', website: 'a.com' })), ['needOrg'])
assert.deepStrictEqual(verifyProblems(f({ orgName: 'x'.repeat(120), category: 'OTHER', website: 'a.com' })), [])
assert.deepStrictEqual(verifyBody(f({ orgName: ' Org ', category: 'BUSINESS', website: 'shop.in', officialEmail: ' Desk@Shop.IN ', note: ' ' })),
  { orgName: 'Org', category: 'BUSINESS', website: 'https://shop.in', officialEmail: 'desk@shop.in', note: undefined })
assert.strictEqual(verifyBody(f({ orgName: 'O', category: 'BUSINESS', website: 'http://shop.in' })).website, 'http://shop.in')
assert.strictEqual(verifyBody(f({ orgName: 'O', category: 'BUSINESS', officialEmail: 'a@b.in' })).website, undefined)
ok('verification form: same rules as the server; body cleaned')

const req = (status: string, reviewNote: string | null = null) => ({ status, reviewNote })
assert.deepStrictEqual(verifyStatus(undefined), { kind: 'none' })
assert.deepStrictEqual(verifyStatus({ verified: true, verifiedOrgName: 'Org', latest: req('APPROVED') }), { kind: 'verified', org: 'Org' })
assert.deepStrictEqual(verifyStatus({ verified: false, verifiedOrgName: null, latest: req('PENDING') }), { kind: 'pending' })
assert.deepStrictEqual(verifyStatus({ verified: false, verifiedOrgName: null, latest: req('REJECTED', 'No proof') }), { kind: 'rejected', note: 'No proof' })
assert.deepStrictEqual(verifyStatus({ verified: false, verifiedOrgName: null, latest: req('CANCELLED') }), { kind: 'cancelled' })
assert.deepStrictEqual(verifyStatus({ verified: false, verifiedOrgName: null, latest: req('APPROVED') }), { kind: 'none' }, 'approved then badge removed (rename) → can ask again')
assert.deepStrictEqual(verifyStatus({ verified: false, verifiedOrgName: null, latest: null }), { kind: 'none' })
ok('verification status shown to the owner')

// Channel screen: admins get Followers + Verification; followers are told admins can see them; badge shows the org.
const ch = read('src/app/channel/[id].tsx')
assert.match(ch, /isAdmin && <MenuRow icon="people-outline" label=\{ca\('ca\.followers'\)\}/)
assert.match(ch, /isAdmin && <MenuRow icon="shield-checkmark-outline" label=\{ca\('ca\.verify\.menu'\)\}/)
assert.match(ch, /isAdmin \? par\('par\.ch\.publicNote'\) : ca\('ca\.followNote'\)/)
assert.match(ch, /ca\('ca\.badge', \{ org: c\.verifiedOrgName \|\| c\.name \}\)/)
assert.match(read('src/features/settings/SettingsSections.tsx'), /reviewer\.data\?\.reviewer && <><Sep \/><NavItem icon="radio-outline" label=\{ca\('ca\.review\.row'\)\} onPress=\{\(\) => router\.push\('\/admin\/channel-verification'/)
const verifyScreen = read('src/app/channel-admin/verification.tsx')
assert.match(verifyScreen, /const canApply = owner && \(st\.kind === 'none' \|\| st\.kind === 'rejected' \|\| st\.kind === 'cancelled'\)/)
assert.match(read('src/app/admin/channel-verification.tsx'), /disabled=\{!reason\.trim\(\)\}/, 'a rejection needs a reason (server checks too)')
ok('channel screens wired: followers, verification, reviewer queue, badge, follower notice')

// ── scheduled messages ──
const now = Date.parse('2026-12-03T10:00:00Z')
assert.ok(!validScheduleTime(new Date(now + 60_000), now), '1 min is too soon (server needs 1 min + travel time)')
assert.ok(!validScheduleTime(new Date(now + 119_000), now))
assert.ok(validScheduleTime(new Date(now + 120_000), now))
assert.ok(validScheduleTime(new Date(now + SCHEDULE_MAX_MS), now))
assert.ok(!validScheduleTime(new Date(now + SCHEDULE_MAX_MS + 1), now))
assert.ok(!validScheduleTime(new Date(NaN), now))
assert.ok(!validScheduleTime(new Date(now - 1000), now))
ok('schedule window: 2 minutes to 30 days')

const at = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo, d, h, mi, 0, 0)
let p = schedulePresets(at(2026, 11, 3, 10)) // Thu 3 Dec, 10:00 local
assert.deepStrictEqual(p.map((x) => x.key), ['1h', 'tonight', 'tomorrow', 'monday'])
assert.strictEqual(p[1].at.getHours(), 20)
assert.strictEqual(p[2].at.getDate(), 4); assert.strictEqual(p[2].at.getHours(), 9)
assert.strictEqual(p[3].at.getDay(), 1); assert.strictEqual(p[3].at.getDate(), 7)
p = schedulePresets(at(2026, 11, 3, 19, 30))
assert.deepStrictEqual(p.map((x) => x.key), ['1h', 'tomorrow', 'monday'], 'no "tonight" when 8 PM is under an hour away')
p = schedulePresets(at(2026, 11, 6, 10)) // Sunday → tomorrow is Monday → no separate Monday pick
assert.deepStrictEqual(p.map((x) => x.key), ['1h', 'tonight', 'tomorrow'])
p = schedulePresets(at(2026, 11, 7, 10)) // Monday → next Monday, a week later
assert.strictEqual(p[3].at.getDate(), 14)
for (const x of schedulePresets(at(2026, 11, 3, 10))) assert.ok(validScheduleTime(x.at, at(2026, 11, 3, 10).getTime()), 'every preset is valid: ' + x.key)
ok('quick picks')

const L = (id: string, extra: Partial<LocalScheduled> = {}): LocalScheduled =>
  ({ id, cid: 'c-' + id, key: 'direct:u2', body: { text: 'hi ' + id, sentAt: '2026-12-03T12:00:00.000Z' }, sendAt: '2026-12-03T12:00:00Z', createdAt: '2026-12-03T10:00:00Z', status: 'SCHEDULED', reason: null, ...extra })
const S = (id: string, status: ScheduledView['status'], extra: Partial<ScheduledView> = {}): ScheduledView =>
  ({ id, kind: 'DIRECT', targetId: 'u2', clientMessageId: 'c-' + id, sendAt: '2026-12-03T12:00:00Z', status, failureReason: null, envelopeId: null, sentAt: null, createdAt: '2026-12-03T10:00:00Z', fromThisDevice: true, ...extra })
const plan = reconcilePlan(
  [L('a'), L('b'), L('c'), L('d'), L('e'), L('f'), L('g', { phoneTried: true, status: 'FAILED' }), L('h', { createdAt: '2026-12-03T08:00:00Z' }), L('i', { createdAt: '2026-12-01T10:00:00Z' })],
  [S('a', 'SENT', { envelopeId: 'env-a', sentAt: '2026-12-03T12:00:05Z' }), S('b', 'CANCELLED'), S('c', 'NEEDS_PHONE'), S('d', 'SCHEDULED'),
    S('e', 'SCHEDULED', { sendAt: '2026-12-04T09:00:00Z' }), S('f', 'FAILED', { failureReason: 'You blocked this person.' }), S('g', 'NEEDS_PHONE')],
  now)
assert.deepStrictEqual(plan.map((a) => `${a.op}:${a.local.id}`), ['insertSent:a', 'drop:b', 'sendFromPhone:c', 'update:e', 'update:f', 'update:g', 'drop:i'])
const ins = plan[0] as Extract<typeof plan[number], { op: 'insertSent' }>
assert.strictEqual(ins.envelopeId, 'env-a')
assert.deepStrictEqual((plan[3] as Extract<typeof plan[number], { op: 'update' }>).patch, { sendAt: '2026-12-04T09:00:00Z', status: 'SCHEDULED', reason: null })
assert.deepStrictEqual((plan[4] as Extract<typeof plan[number], { op: 'update' }>).patch, { sendAt: '2026-12-03T12:00:00Z', status: 'FAILED', reason: 'You blocked this person.' })
// g: the phone already tried and was refused → not sent again automatically (only its status is refreshed).
assert.ok(!plan.some((a) => a.op === 'sendFromPhone' && a.local.id === 'g'))
// h: missing on the server but only just created (list may lag) → kept; i: missing for over a day → forgotten.
assert.ok(!plan.some((a) => a.local.id === 'h'))
assert.deepStrictEqual(reconcilePlan([L('j', { status: 'FAILED', reason: null })], [S('j', 'FAILED', { failureReason: 'Removed from the group' })], now).map((a) => a.op), ['update'], 'only the reason changed')
assert.deepStrictEqual(reconcilePlan([L('k', { status: 'FAILED', reason: 'same' })], [S('k', 'FAILED', { failureReason: 'same' })], now), [], 'nothing changed → nothing to do')
assert.deepStrictEqual(reconcilePlan([L('x')], [S('x', 'SENT')], now).map((a) => a.op), ['drop'], 'SENT without an envelope id → forget, nothing to show')
assert.deepStrictEqual(reconcilePlan([], [S('z', 'SENT', { envelopeId: 'e' })], now), [], 'other devices\' schedules are not ours to show')
ok('reconcile: sent → into the chat once; needs-phone → this phone sends; refused → stop retrying')

const list = scheduledFor([L('late', { sendAt: '2026-12-05T00:00:00Z' }), L('soon', { sendAt: '2026-12-03T11:00:00Z' }), L('other', { key: 'group:g1' })], 'direct:u2')
assert.deepStrictEqual(list.map((x) => x.id), ['soon', 'late'])
ok('this chat\'s list, soonest first')

// Wiring: hold Send schedules (not while editing); the composer is cleared only after the server accepted it;
// the phone encrypts with body.sentAt = chosen time and the same clientMessageId is used if it sends it itself.
const chat = read('src/app/chat/[id].tsx')
assert.match(chat, /onPress=\{send\} onLongPress=\{editing \? undefined : openSchedule\}/)
const schedAt = chat.slice(chat.indexOf('async function scheduleAt'), chat.indexOf('function onReact'))
assert.ok(schedAt.indexOf("setText('')") > schedAt.indexOf('scheduleMessage('), 'text cleared only after scheduling worked')
const store = read('src/features/chat/messageStore.ts')
const sm = store.slice(store.indexOf('async scheduleMessage('), store.indexOf('placeScheduledSent(local, envelopeId) {'))
assert.match(sm, /const sentAt = sendAt\.toISOString\(\)/)
assert.match(sm, /sealForUsers\(users, JSON\.stringify\(body\)\)/)
assert.match(sm, /ciphertext: E2EE_MARKER/)
const now2 = store.slice(store.indexOf('async sendScheduledNow('), store.indexOf('async sendSelect('))
assert.match(now2, /clientMessageId: local\.cid/g)
assert.match(read('src/core/auth/session.ts'), /useScheduledStore\.getState\(\)\.reset\(\)/, 'another account signing in wipes the scheduled copies')
assert.match(read('src/core/AppServices.tsx'), /startScheduledSync\(\)/)
ok('composer wiring and encryption path')

// ── strings: every key in every language, same placeholders ──
for (const [name, table] of [['channelAdmin', channelAdminStrings], ['scheduled', scheduledStrings]] as const) {
  const en = table.en as Record<string, string>
  for (const l of ['te', 'ta', 'hi'] as const) {
    const tl = table[l] as Record<string, string>
    assert.deepStrictEqual(Object.keys(tl).sort(), Object.keys(en).sort(), `${name} ${l} keys`)
    for (const k of Object.keys(en)) {
      const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',')
      assert.strictEqual(ph(tl[k]), ph(en[k]), `${name} ${l} ${k} placeholders`)
      assert.ok(tl[k].trim() && tl[k] !== en[k] || /ExiWave|NGO/.test(en[k]), `${name} ${l} ${k} translated`)
    }
  }
}
ok('channel and scheduling strings complete in en/te/ta/hi')

console.log(`owner-1203c: ${n} checks passed`)

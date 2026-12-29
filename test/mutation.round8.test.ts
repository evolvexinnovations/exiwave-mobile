import './setup'
import { netStrings } from '../src/core/i18n/extra/net1130'
import assert from 'node:assert'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { tNow } from '../src/core/i18n'
import type { StringKey } from '../src/core/i18n/strings'
import { ApiError, UserFacingError, errorMessage, toApiError, type ErrorKind } from '../src/shared/errors'
import { firebaseCode, firebaseError, firebaseErrorMessage, FIREBASE_FALLBACK_CODES } from '../src/core/auth/firebaseErrors'
import * as E from '../src/features/chat/events'
import * as M from '../src/features/chat/round8Model'
import { CHECKUP_CARDS } from '../src/features/privacy/checkupModel'
import { round8MoreStrings } from '../src/core/i18n/extra/round8more'
import { parseCallData, applyCallData, forgetParticipant, EMPTY_REACTIONS, MAX_FLOATING_PER_TILE, type ReactionsState } from '../src/features/calls/reactionsModel'
import { APP_LOCK_MODES, LOCK_DELAY_MS, lockOnResume } from '../src/features/security/appLockModel'
import { mightBeSecret, makeStoredSecret, checkSecret, parseStoredSecret } from '../src/features/security/secretCodeModel'
import { squareCrop, pickQuality, stickerFileName, STICKER_MAX_BYTES } from '../src/features/stickers/stickerModel'
import { bannerFor, talkingLine, withMe, VOICE_CHAT_STARTED } from '../src/features/voicechat/voiceChatModel'
import ionicons from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json'

/**
 * Tests written from the Stryker run on round 8: each block pins behaviour that a surviving mutant
 * showed was unchecked. Grouped by source file.
 */
let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }
const HOUR = 3_600_000
const NOW = Date.parse('2026-11-02T10:00:00Z')

// =============================================================== shared/errors.ts
const KIND_KEY: Record<ErrorKind, StringKey> = {
  UNAUTHENTICATED: 'err.unauthenticated', FORBIDDEN: 'err.forbidden', NOT_FOUND: 'err.notFound', VALIDATION: 'err.validation',
  CONFLICT: 'err.conflict', RATE_LIMITED: 'err.rateLimited', COMMUNICATION_NOT_ALLOWED: 'err.commNotAllowed',
  SERVER: 'err.generic', NETWORK: 'err.network'
}
const defaultText = (k: ErrorKind) => tNow(KIND_KEY[k])
const resp = (status: number | undefined, data?: object) => ({ response: { status, data: data && { success: false, ...data } } })
{
  // The default sentences are all different, so a test that compares against one really pins it.
  const texts = Object.values(KIND_KEY).filter((k) => k !== 'err.generic').map((k) => tNow(k))
  assert.strictEqual(new Set(texts).size, texts.length)
  for (const t of texts) assert.ok(t.length > 3)
}
{
  // Every backend errorCode (com.exiwave.common.error.ErrorCode) → kind. Status 418 maps to SERVER, so the
  // kind must come from the code alone.
  const CODES: Record<string, ErrorKind> = {
    UNAUTHENTICATED: 'UNAUTHENTICATED', SESSION_EXPIRED: 'UNAUTHENTICATED', INVALID_TOKEN: 'UNAUTHENTICATED',
    SESSION_REVOKED: 'UNAUTHENTICATED', ACCOUNT_TERMINATED: 'UNAUTHENTICATED',
    ACCOUNT_SUSPENDED: 'FORBIDDEN', FORBIDDEN: 'FORBIDDEN', PERMISSION_DENIED: 'FORBIDDEN', CONFIRMATION_REQUIRED: 'FORBIDDEN',
    COMMUNICATION_NOT_ALLOWED: 'COMMUNICATION_NOT_ALLOWED',
    NOT_FOUND: 'NOT_FOUND', RESOURCE_NOT_FOUND: 'NOT_FOUND',
    BAD_REQUEST: 'VALIDATION', VALIDATION_FAILED: 'VALIDATION', BUSINESS_RULE_VIOLATION: 'VALIDATION',
    PAYLOAD_TOO_LARGE: 'VALIDATION', UNSUPPORTED_MEDIA_TYPE: 'VALIDATION',
    CONFLICT: 'CONFLICT', DUPLICATE_RESOURCE: 'CONFLICT', INVALID_STATE: 'CONFLICT',
    RATE_LIMITED: 'RATE_LIMITED', TOO_MANY_ATTEMPTS: 'RATE_LIMITED', QUOTA_EXCEEDED: 'RATE_LIMITED',
    DEPENDENCY_UNAVAILABLE: 'SERVER', INTERNAL_ERROR: 'SERVER'
  }
  for (const [code, kind] of Object.entries(CODES)) {
    const e = toApiError(resp(418, { errorCode: code, message: 'Server says hi', reference: 'r1' })) as ApiError
    assert.ok(e instanceof ApiError, code)
    assert.strictEqual(e.kind, kind, code)
    assert.strictEqual(e.code, code)
    assert.strictEqual(e.status, 418)
    assert.strictEqual(e.reference, 'r1')
    // Trusted-message rule: a known non-SERVER code shows the server's sentence; SERVER never does.
    assert.strictEqual(e.message, kind === 'SERVER' ? defaultText('SERVER') : 'Server says hi', code)
    // Without a server sentence the kind's own default is used.
    const bare = toApiError(resp(418, { errorCode: code })) as ApiError
    assert.strictEqual(bare.message, defaultText(kind), code)
  }
  ok(`errors: all ${Object.keys(CODES).length} error codes → kind, trusted text and defaults`)
}
{
  // The code wins over the HTTP status.
  const e = toApiError(resp(404, { errorCode: 'TOO_MANY_ATTEMPTS' })) as ApiError
  assert.strictEqual(e.kind, 'RATE_LIMITED')
  for (const code of ['DEPENDENCY_UNAVAILABLE', 'INTERNAL_ERROR']) {
    const s = toApiError(resp(400, { errorCode: code, message: 'stack trace' })) as ApiError
    assert.deepStrictEqual([s.kind, s.message], ['SERVER', defaultText('SERVER')], code)
  }
  ok('errors: errorCode decides the kind, not the status')
}
{
  // Every HTTP status → kind when no errorCode is sent; server text is never trusted without a code.
  const STATUS: [number, ErrorKind][] = [
    [401, 'UNAUTHENTICATED'], [403, 'RATE_LIMITED'] /* 29 Dec: a bare 403 is the edge firewall */, [404, 'NOT_FOUND'], [409, 'CONFLICT'], [429, 'RATE_LIMITED'],
    [400, 'VALIDATION'], [413, 'VALIDATION'], [415, 'VALIDATION'], [422, 'VALIDATION'],
    [402, 'SERVER'], [405, 'SERVER'], [410, 'NOT_FOUND'], [500, 'SERVER'], [502, 'SERVER'], [503, 'SERVER']
  ]
  for (const [status, kind] of STATUS) {
    const e = toApiError(resp(status, { message: 'raw server text' })) as ApiError
    assert.strictEqual(e.kind, kind, String(status))
    assert.strictEqual(e.status, status)
    assert.strictEqual(e.code, null)
    // 502/503/504 = the server is temporarily unavailable: its own plain sentence (TC-09 E, 30 Nov).
    assert.strictEqual(e.message, status === 502 || status === 503 ? netStrings.en['net.err.server'] : defaultText(kind), String(status))
  }
  ok('errors: every HTTP status → kind, default sentence when no code')
  const noStatus = toApiError(resp(undefined, { errorCode: 'NOT_A_CODE' })) as ApiError
  assert.strictEqual(noStatus.status, 500); assert.strictEqual(noStatus.kind, 'SERVER')
  ok('errors: missing status counts as 500 / SERVER')
  const noBody = toApiError({ response: { status: 404 } }) as ApiError
  assert.deepStrictEqual([noBody.kind, noBody.code, noBody.reference, noBody.details, noBody.message], ['NOT_FOUND', null, null, undefined, defaultText('NOT_FOUND')])
  ok('errors: a response without a body still maps by status')
  const details = toApiError(resp(400, { errorCode: 'VALIDATION_FAILED', details: { phone: 'invalid' } })) as ApiError
  assert.deepStrictEqual(details.details, { phone: 'invalid' })
  ok('errors: field details are kept')
}
{
  // No response at all: network vs timeout vs generic. Always kind NETWORK, nothing else set.
  for (const msg of ['Network Error', 'timeout of 15000ms exceeded', 'Request aborted', 'NETWORK DOWN']) {
    const e = toApiError(new Error(msg)) as ApiError
    // 30 Nov (TC-09 E): a timeout and "couldn't connect" now get their own plain sentences.
    const text = /timeout/i.test(msg) ? netStrings.en['net.err.timeout'] : netStrings.en['net.err.unreachable']
    assert.deepStrictEqual([e.message, e.kind, e.code, e.status, e.reference], [text, 'NETWORK', null, null, null], msg)
  }
  for (const err of [new Error('boom'), {}, null, undefined, 'string error', { message: '' }]) {
    const e = toApiError(err) as ApiError
    assert.ok(e instanceof ApiError)
    assert.deepStrictEqual([e.message, e.kind], [tNow('err.generic'), 'NETWORK'], String(err))
  }
  ok('errors: network / timeout / aborted → "No connection"; anything else → generic')
}
{
  // SERVER reference suffix.
  const srv = toApiError(resp(503, { errorCode: 'DEPENDENCY_UNAVAILABLE', reference: 'abc123' }))
  assert.strictEqual(errorMessage(srv), `${netStrings.en['net.err.server']} (ref abc123)`)  // 503 = temporarily unavailable (30 Nov)
  assert.strictEqual(errorMessage(toApiError(resp(500, {}))), defaultText('SERVER'))
  assert.strictEqual(errorMessage(toApiError(resp(400, { errorCode: 'BAD_REQUEST', message: 'Bad phone', reference: 'x9' }))), 'Bad phone')
  assert.strictEqual(errorMessage(toApiError(new Error('Network Error'))), netStrings.en['net.err.unreachable'])
  ok('errors: only SERVER failures carry "(ref …)"')
}
{
  // UserFacingError / ApiError passthrough.
  const u = new UserFacingError('Wrong code. Try again.', 'auth/x')
  assert.strictEqual(toApiError(u), u)
  assert.strictEqual(errorMessage(u), 'Wrong code. Try again.')
  assert.strictEqual(u.name, 'UserFacingError'); assert.strictEqual(u.code, 'auth/x')
  const a = new ApiError('m', 'SERVER', null, 500, 'ref')
  assert.strictEqual(a.name, 'ApiError'); assert.strictEqual(toApiError(a), a)
  assert.strictEqual(errorMessage(new Error('secret detail')), tNow('err.generic'))
  assert.strictEqual(errorMessage('nope', 'Fallback'), 'Fallback')
  assert.strictEqual(errorMessage(undefined, ''), '')
  ok('errors: UserFacingError passes through; unknown errors use the fallback')
}

// =============================================================== core/auth/firebaseErrors.ts
{
  const FB: [string, StringKey][] = [
    ['auth/invalid-phone-number', 'auth.fb.invalidPhone'], ['auth/too-many-requests', 'auth.fb.tooMany'],
    ['auth/invalid-verification-code', 'auth.fb.wrongCode'], ['auth/session-expired', 'auth.fb.expired'],
    ['auth/code-expired', 'auth.fb.expired'], ['auth/quota-exceeded', 'auth.fb.quota'],
    ['auth/network-request-failed', 'auth.fb.network'], ['auth/missing-client-identifier', 'auth.fb.notAuthorised'],
    ['auth/app-not-authorized', 'auth.fb.notAuthorised']
  ]
  const fallbackText = tNow('auth.verifyFailed')
  for (const [code, key] of FB) {
    const raw = Object.assign(new Error(`[${code}] native text`), { code })
    assert.strictEqual(firebaseErrorMessage(raw), tNow(key), code)
    assert.notStrictEqual(tNow(key), fallbackText)
    const fe = firebaseError(raw)
    assert.ok(fe instanceof UserFacingError)
    assert.strictEqual(fe.code, code); assert.strictEqual(fe.message, tNow(key))
    assert.strictEqual(firebaseCode(raw), code)
  }
  assert.strictEqual(new Set(FB.map(([, k]) => tNow(k))).size, 7)
  ok('firebase: every known code → its own message')
}
{
  assert.deepStrictEqual([...FIREBASE_FALLBACK_CODES].sort(), ['auth/app-not-authorized', 'auth/missing-client-identifier', 'auth/quota-exceeded', 'auth/too-many-requests'])
  ok('firebase: exactly these four codes fall back to ExiWave SMS')
}
{
  assert.strictEqual(firebaseCode(null), ''); assert.strictEqual(firebaseCode(undefined), ''); assert.strictEqual(firebaseCode({}), '')
  assert.strictEqual(firebaseError(null).code, '')
  assert.strictEqual(firebaseErrorMessage(null), tNow('auth.verifyFailed'))
  assert.strictEqual(firebaseErrorMessage({ code: 'auth/internal-error', message: 'not an Error' }), tNow('auth.verifyFailed'))
  assert.strictEqual(firebaseErrorMessage(new Error('')), tNow('auth.verifyFailed'))
  ok('firebase: no code / not an Error → "Verification failed"')
  const msg = (m: string) => firebaseErrorMessage(Object.assign(new Error(m), { code: 'auth/internal-error' }))
  assert.strictEqual(msg('[auth/internal-error] Something broke'), 'Something broke')
  assert.strictEqual(msg('[auth/internal-error]Something broke'), 'Something broke')
  assert.strictEqual(msg('Plain native text'), 'Plain native text')
  assert.strictEqual(msg('Error [x] in the middle'), 'Error [x] in the middle')
  ok('firebase: unknown codes show the native text without its "[code]" prefix')
}

// =============================================================== features/chat/events.ts
{
  const start = new Date(NOW + 2 * HOUR)
  assert.deepStrictEqual(E.RSVP_RESPONSES, ['going', 'maybe', 'no'])
  const r = E.validateEventDraft('e', { title: 'Lunch', startsAt: start }, NOW)
  assert.deepStrictEqual(r, { event: { id: 'e', title: 'Lunch', startsAt: start.toISOString() } })
  ok('event draft: optional fields may be left out')
  const end = new Date(start.getTime() + HOUR)
  const full = E.validateEventDraft('e', { title: 'Lunch', startsAt: start, endsAt: end, callLink: '  http://meet.example/x  ' }, NOW)
  assert.deepStrictEqual(full, { event: { id: 'e', title: 'Lunch', startsAt: start.toISOString(), endsAt: end.toISOString(), callLink: 'http://meet.example/x' } })
  ok('event draft: end kept, call link trimmed, http allowed')
  const bad = E.validateEventDraft('e', { title: 'L', startsAt: start, callLink: 'see https://evil.example' }, NOW)
  assert.ok('event' in bad && bad.event.callLink === undefined)
  ok('event draft: call link must start with http(s)://')
  assert.ok('event' in E.validateEventDraft('e', { title: 'L', startsAt: new Date(NOW) }, NOW))
  assert.ok('event' in E.validateEventDraft('e', { title: 'L', startsAt: new Date(NOW - 60_000) }, NOW))
  assert.deepStrictEqual(E.validateEventDraft('e', { title: 'L', startsAt: new Date(NOW - 60_001) }, NOW), { error: 'past' })
  ok('event draft: one minute of grace for "now"')
  assert.deepStrictEqual(E.validateEventDraft('e', { title: 'L', startsAt: start, endsAt: new Date(start.getTime()) }, NOW), { error: 'end' })
  assert.deepStrictEqual(E.validateEventDraft('e', { title: 'L', startsAt: new Date('x') }, NOW), { error: 'start' })
  ok('event draft: end equal to start is refused')
}
{
  const ev: E.EventBody = { id: 'e', title: 'Meet', startsAt: new Date(NOW + 3 * HOUR).toISOString() }
  const body = (b: object) => b as Parameters<typeof E.isEventBody>[0]
  assert.strictEqual(E.isEventBody(null), false)
  assert.strictEqual(E.isEventBody(body({ kind: 'text', event: ev, sentAt: '' })), false)
  assert.strictEqual(E.isEventBody(body({ kind: 'event', event: { ...ev, id: 7 }, sentAt: '' })), false)
  assert.strictEqual(E.isEventBody(body({ kind: 'event', event: { ...ev, title: null }, sentAt: '' })), false)
  assert.strictEqual(E.isEventBody(body({ kind: 'event', event: { ...ev, startsAt: 1730000000000 }, sentAt: '' })), false)
  assert.strictEqual(E.isEventBody(body({ kind: 'event', event: { ...ev, startsAt: 2026 }, sentAt: '' })), false)
  ok('event body: kind, id, title and an ISO start are all required')
  assert.strictEqual(E.eventPreview(body({ kind: 'text', text: 'hi', sentAt: '' })), null)
  assert.strictEqual(E.eventPreview(body({ kind: 'event', event: ev, sentAt: '' })), '📅 Event: Meet')
  assert.strictEqual(E.eventPreview(body({ kind: 'event', event: { ...ev, canceled: true }, sentAt: '' })), '📅 Canceled: Meet')
  ok('event preview: only for events; canceled shown')
}
{
  const startIso = new Date(NOW + 3 * HOUR).toISOString()
  const endIso = new Date(NOW + 4 * HOUR).toISOString()
  assert.deepStrictEqual(E.sanitizePatch(null), {}); assert.deepStrictEqual(E.sanitizePatch('x'), {})
  assert.deepStrictEqual(E.sanitizePatch({}), {})
  ok('event patch: nothing in → nothing out (no undefined keys)')
  assert.deepStrictEqual(E.sanitizePatch({
    title: '  ' + 'T'.repeat(120) + ' ', description: ' ' + 'D'.repeat(600), location: ' ' + 'L'.repeat(300),
    startsAt: startIso, endsAt: endIso, callLink: 'HTTPS://meet.example/a', canceled: false
  }), { title: 'T'.repeat(100), description: 'D'.repeat(500), location: 'L'.repeat(200), startsAt: startIso, endsAt: endIso, callLink: 'HTTPS://meet.example/a', canceled: false })
  ok('event patch: trimmed and clamped like a new event')
  assert.deepStrictEqual(E.sanitizePatch({ title: '   ', description: 5, startsAt: 'soon', endsAt: 'later', location: null, callLink: 'ftp://x', canceled: 'yes' }), {})
  assert.deepStrictEqual(E.sanitizePatch({ callLink: 'see https://x.example' }), {})
  assert.deepStrictEqual(E.sanitizePatch({ callLink: 7 }), {})
  assert.deepStrictEqual(E.sanitizePatch({ callLink: 'http://meet.example/b', startsAt: 2026 }), { callLink: 'http://meet.example/b' })
  ok('event patch: blank title, bad dates, non-http links and wrong types dropped')
  assert.deepStrictEqual(E.sanitizePatch({ description: '', endsAt: '', location: '', callLink: '' }), { description: '', endsAt: '', location: '', callLink: '' })
  ok('event patch: empty strings are kept so they can clear fields')
}
{
  const ev: E.EventBody = { id: 'e', title: 'Meet', startsAt: new Date(NOW + 3 * HOUR).toISOString(), description: 'Bring food', location: 'Park', callLink: 'https://x', endsAt: new Date(NOW + 4 * HOUR).toISOString() }
  assert.deepStrictEqual(E.applyEventPatch(ev, { title: 'Meet 2' }), { ...ev, title: 'Meet 2' })
  ok('event update: untouched optional fields stay')
  assert.deepStrictEqual(E.applyEventPatch(ev, { description: '', callLink: '' }), { id: 'e', title: 'Meet', startsAt: ev.startsAt, location: 'Park', endsAt: ev.endsAt })
  ok('event update: empty strings clear fields')
  assert.strictEqual(E.applyEventPatch(ev, { endsAt: ev.startsAt }).endsAt, undefined)
  const later = new Date(NOW + 5 * HOUR).toISOString()
  assert.strictEqual(E.applyEventPatch(ev, { endsAt: later }).endsAt, later)
  ok('event update: end must be after start')
}
{
  const ev: E.EventBody = { id: 'e', title: 'Meet', startsAt: new Date(NOW + 3 * HOUR).toISOString() }
  const junk = { ...ev, rsvps: { u1: 'going', u2: 'yes' } } as unknown as E.EventBody
  assert.deepStrictEqual(E.rsvpSummary(junk), { going: ['u1'], maybe: [], no: [] })
  ok('RSVP: unknown stored answers are ignored')
  assert.strictEqual(E.myRsvp(ev, 'u1'), null)
  assert.strictEqual(E.myRsvp(ev, 'c', 'c'), 'going')
  assert.strictEqual(E.myRsvp(ev, 'u1', 'c'), null)
  assert.strictEqual(E.myRsvp({ ...ev, rsvps: { c: 'no' } }, 'c', 'c'), 'no')
  assert.strictEqual(E.myRsvp({ ...ev, rsvps: { '': 'going' } }, '', ''), null)
  ok('RSVP: creator is going by default; others have no answer')
  assert.strictEqual(E.eventIsOver(ev, Date.parse(ev.startsAt) + HOUR / 2), false)
  assert.strictEqual(E.eventIsOver(ev, Date.parse(ev.startsAt) + HOUR), false)
  assert.strictEqual(E.eventIsOver(ev, Date.parse(ev.startsAt) + HOUR + 1), true)
  const withEnd = { ...ev, endsAt: new Date(NOW + 5 * HOUR).toISOString() }
  assert.strictEqual(E.eventIsOver(withEnd, NOW + 4.5 * HOUR), false)
  ok('event over: strictly after the end (start + 1 h without one)')
  const start = Date.parse(ev.startsAt)
  assert.deepStrictEqual(E.eventReminderTimes(ev, 'going', start - HOUR), [{ kind: 'start', at: start }])
  assert.deepStrictEqual(E.eventReminderTimes(ev, 'going', start), [])
  assert.deepStrictEqual(E.eventReminderTimes({ ...ev, startsAt: 'garbage' }, 'going', NOW), [])
  ok('reminders: a reminder due right now is not scheduled; bad start → none')
}

// =============================================================== features/privacy/checkupModel.ts
{
  const appDir = join(__dirname, '..', 'src', 'app')
  const en = round8MoreStrings.en as Record<string, string>
  const glyphs = ionicons as Record<string, number>
  const values: string[] = []
  for (const c of CHECKUP_CARDS) {
    for (const k of [c.title, c.hint, ...(c.note ? [c.note.title, c.note.body] : [])]) {
      for (const lang of ['en', 'te', 'ta', 'hi'] as const) assert.ok((round8MoreStrings[lang] as Record<string, string>)[k], `${lang}:${k}`)
    }
    assert.ok(c.icon in glyphs, `icon ${c.icon}`)
    assert.ok(c.links.length > 0, c.key)
    for (const l of c.links) {
      assert.ok(en[l.label], `label ${l.label}`)
      assert.ok(l.icon in glyphs, `icon ${l.icon}`)
      assert.match(l.route, /^\/[a-z-]+\/[a-z-]+(\?kind=(groups|about))?$/)
      const path = l.route.split('?')[0]
      assert.ok(existsSync(join(appDir, `${path}.tsx`)), `missing screen for ${l.route}`)
      if (l.value) values.push(`${l.value}→${l.route}`)
    }
  }
  ok('checkup: every text exists in all languages, every icon exists, every link opens a screen')
  assert.strictEqual(new Set(CHECKUP_CARDS.map((c) => c.title)).size, 4)
  assert.strictEqual(new Set(CHECKUP_CARDS.map((c) => c.hint)).size, 4)
  assert.deepStrictEqual(values.sort(), [
    'about→/privacy/visibility?kind=about', 'addMe→/privacy/visibility?kind=groups', 'appLock→/privacy/app-lock',
    'silence→/privacy/calls', 'twoStep→/settings/two-step'
  ])
  ok('checkup: each live value sits on the link that changes it')
  assert.deepStrictEqual(CHECKUP_CARDS.map((c) => c.links.length), [2, 3, 1, 3])
  assert.deepStrictEqual(CHECKUP_CARDS.map((c) => !!c.note), [false, false, true, false])
  ok('checkup: link counts per card; Advanced chat privacy note on the messages card')
}

// =============================================================== features/calls/reactionsModel.ts
{
  assert.strictEqual(parseCallData(null), null); assert.strictEqual(parseCallData(undefined), null)
  assert.deepStrictEqual(parseCallData({ t: 'react', emoji: ' 👍 ' }), { t: 'react', emoji: '👍' })
  assert.deepStrictEqual(parseCallData({ t: 'react', emoji: 'a'.repeat(16) }), { t: 'react', emoji: 'a'.repeat(16) })
  assert.strictEqual(parseCallData({ t: 'react', emoji: 'a'.repeat(17) }), null)
  assert.strictEqual(parseCallData({ t: 'react', emoji: 5 }), null)
  assert.strictEqual(parseCallData({ t: 'caption', emoji: '👍' }), null)
  assert.deepStrictEqual(parseCallData({ t: 'hand', up: true, emoji: '👍' }), { t: 'hand', up: true })
  assert.strictEqual(parseCallData({ t: 'caption', up: true }), null)
  ok('call data: type checked first; emoji trimmed, ≤16 chars')
  let s: ReactionsState = applyCallData(EMPTY_REACTIONS, 'u1', { t: 'hand', up: true }, NOW, 'h1')
  s = applyCallData(s, 'u2', { t: 'hand', up: true }, NOW, 'h2')
  assert.deepStrictEqual(s.hands, { u1: true, u2: true })
  ok('raised hands: a second hand keeps the first')
  let f: ReactionsState = EMPTY_REACTIONS
  for (let i = 0; i < MAX_FLOATING_PER_TILE; i++) f = applyCallData(f, 'u2', { t: 'react', emoji: '👍' }, NOW, `b${i}`)
  f = applyCallData(f, 'u1', { t: 'react', emoji: '🎉' }, NOW, 'a0')
  assert.deepStrictEqual(f.floating.map((x) => x.id), ['b0', 'b1', 'b2', 'b3', 'b4', 'b5', 'a0'])
  ok('reactions: the per-tile cap counts only that person\'s emoji')
  const st: ReactionsState = { floating: [{ id: 'x', from: 'u1', emoji: '👍', at: NOW }, { id: 'y', from: 'u3', emoji: '🎉', at: NOW }], hands: { u2: true } }
  assert.strictEqual(forgetParticipant(st, 'u9'), st)
  assert.deepStrictEqual(forgetParticipant(st, 'u1'), { floating: [{ id: 'y', from: 'u3', emoji: '🎉', at: NOW }], hands: { u2: true } })
  assert.deepStrictEqual(forgetParticipant(st, 'u2'), { floating: st.floating, hands: {} })
  ok('leaving: only that person\'s hand and emoji go; a stranger changes nothing')
}

// =============================================================== features/security/appLockModel.ts
{
  assert.deepStrictEqual(APP_LOCK_MODES, ['off', 'immediately', '1m', '30m'])
  assert.deepStrictEqual(LOCK_DELAY_MS, { immediately: 0, '1m': 60_000, '30m': 1_800_000 })
  assert.strictEqual(lockOnResume('1m', 50_000, 55_000), false)
  assert.strictEqual(lockOnResume('1m', 50_000, 110_000), true)
  assert.strictEqual(lockOnResume('immediately', 5, 5), true)
  ok('app lock: modes in picker order; delay measured from going to background')
}

// =============================================================== features/security/secretCodeModel.ts
async function secretCodeChecks(): Promise<void> {
  const sha = async (s: string) => createHash('sha256').update(s).digest('hex')
  assert.strictEqual(mightBeSecret('1234'), true); assert.strictEqual(mightBeSecret('123'), false)
  ok('secret code: 4+ characters might be the code')
  await assert.rejects(makeStoredSecret('12', 'salt', sha), /^Error: LENGTH$/)
  const stored = await makeStoredSecret('2468', 'salt', sha)
  let calls = 0
  const counting = async (s: string) => { calls++; return sha(s) }
  assert.strictEqual(await checkSecret('24', stored, counting), false)
  assert.strictEqual(calls, 0)
  assert.strictEqual(await checkSecret('2468', stored, counting), true)
  ok('secret code: too short to be a code → never hashed')
  const h = 'a'.repeat(64)
  const p = (o: object) => parseStoredSecret(JSON.stringify(o))
  assert.deepStrictEqual(p({ v: 1, salt: 's', hash: h }), { v: 1, salt: 's', hash: h })
  assert.strictEqual(p({ v: 2, salt: 's', hash: h }), null)
  assert.strictEqual(p({ v: 1, salt: 5, hash: h }), null)
  assert.strictEqual(p({ v: 1, salt: 's', hash: [h] }), null)
  assert.strictEqual(p({ v: 1, salt: 's', hash: 'x' + h }), null)
  assert.strictEqual(p({ v: 1, salt: 's', hash: h + 'x' }), null)
  ok('secret code: a stored record must be v1 with a string salt and a 64-hex hash')
}

// =============================================================== features/stickers/stickerModel.ts
{
  assert.strictEqual(STICKER_MAX_BYTES, 102_400)
  assert.strictEqual(pickQuality([{ q: 0.8, bytes: 102_400 }, { q: 0.6, bytes: 10 }]), 0.8)
  assert.strictEqual(pickQuality([{ q: 0.8, bytes: 90_000 }, { q: 0.6, bytes: 10 }]), 0.8)
  ok('sticker: exactly 100 KB fits')
  assert.deepStrictEqual(squareCrop({ originX: 0, originY: 250, width: 100, height: 100 }, 400, 300), { originX: 0, originY: 200, width: 100, height: 100 })
  ok('sticker: crop kept inside the image vertically')
  assert.strictEqual(stickerFileName('a/b c.d'), 'a_b_c_d.webp')
  ok('sticker: unsafe file-name characters replaced with _')
}

// =============================================================== features/chat/round8Model.ts
{
  const sentAt = new Date(NOW - 10_000).toISOString()
  assert.strictEqual(M.shouldSweep({ sentAt, body: { ttlSeconds: -5 } }, NOW), false)
  assert.strictEqual(M.shouldSweep({ sentAt: 'nope', body: { ttlSeconds: 5 } }, NOW), false)
  assert.strictEqual(M.shouldSweep({ sentAt, body: { ttlSeconds: 10 } }, NOW), true)
  assert.strictEqual(M.shouldSweep({ sentAt, body: { ttlSeconds: 11 } }, NOW), false)
  ok('sweep: negative timer / bad date never sweep; due exactly at expiry')
  assert.strictEqual(M.canKeep({ body: { kind: 'system', ttlSeconds: 60 } }, 60), false)
  assert.strictEqual(M.canKeep({ body: { kind: 'text', ttlSeconds: 60 } }, 0), true)
  ok('keep: system lines cannot be kept')
  const seven = new Date(2026, 10, 2, 19, 0, 0, 0)
  assert.deepStrictEqual(M.reminderPresets(seven).map((p) => p.key), ['1h', 'tonight', 'tomorrow'])
  ok('reminders: "Tonight" still offered at exactly 7 PM')
  const now = NOW
  assert.strictEqual(M.validReminderTime(new Date(now + 60_000), now), false)
  assert.strictEqual(M.validReminderTime(new Date(now + 60_001), now), true)
  assert.strictEqual(M.validReminderTime(new Date(now + 30 * 24 * HOUR), now), true)
  assert.strictEqual(M.validReminderTime(new Date(now + 366 * 24 * HOUR), now), false)
  assert.strictEqual(M.validReminderTime(new Date(now + 366 * 24 * HOUR - 1), now), true)
  ok('reminders: more than a minute ahead, under 366 days')
  const msgs = [
    { id: 'a', sentAt: new Date(2026, 10, 1, 23, 0).toISOString() },
    { id: 'b', sentAt: new Date(2026, 10, 2, 0, 0).toISOString() },
    { id: 'c', sentAt: new Date(2026, 10, 2, 5, 0).toISOString() }
  ]
  assert.strictEqual(M.firstOnOrAfter(msgs, new Date(2026, 10, 2, 10, 30)), 'b')
  assert.strictEqual(M.firstOnOrAfter(msgs.slice(2), new Date(2026, 10, 2, 10, 30)), 'c')
  ok('search by date: from local midnight, inclusive')
}
{
  const name = (id: string) => id === 'long' ? 'N'.repeat(100) : id
  const msgs = [
    { senderId: 'A', sentAt: '1', body: { kind: 'system', text: 'joined' } },
    { senderId: 'A', sentAt: '2', body: { kind: 'image' } },
    { senderId: 'A', sentAt: '3', body: { text: '   ' } },
    { senderId: 'long', sentAt: '4', body: { text: 'hello' } }
  ]
  assert.deepStrictEqual(M.buildSummaryInput(msgs, name), [{ from: 'N'.repeat(80), text: 'hello', at: '4' }])
  ok('summary input: system, text-less and blank messages skipped; names ≤80')
  const full = [
    { senderId: 'A', sentAt: 'old', body: { text: 'x' } },
    { senderId: 'A', sentAt: 'new', body: { text: 'y'.repeat(M.SUMMARY_MAX_CHARS - 2) } }
  ]
  assert.deepStrictEqual(M.buildSummaryInput(full, name).map((i) => i.at), ['new'])
  ok('summary input: stops when no room is left (no empty items)')
  assert.strictEqual(M.summaryLang('ta'), 'ta'); assert.strictEqual(M.summaryLang('hi'), 'hi'); assert.strictEqual(M.summaryLang('fr'), 'en')
  ok('summary language: ta and hi kept')
}
{
  // Notification category / action ids are registered with the OS and must not change.
  assert.deepStrictEqual([M.CHAT_CATEGORY, M.ACTION_REPLY, M.ACTION_READ], ['chat-message', 'reply', 'mark-read'])
  assert.strictEqual(M.chatKeyFromNotification({ type: 'message.new' }), null)
  const data = { type: 'message.new', senderId: 'u1' }
  assert.deepStrictEqual(M.parseChatAction(M.ACTION_REPLY, undefined, data), { kind: 'read', key: 'direct:u1' })
  const long = M.parseChatAction(M.ACTION_REPLY, 'z'.repeat(5000), data)
  assert.ok(long && long.kind === 'reply' && long.text.length === 4096)
  ok('notification reply: empty → mark read; text capped at 4096')
  assert.strictEqual(M.routeOfKey('groupX'), null)
  assert.strictEqual(M.routeOfKey('channel:x'), null)
  assert.deepStrictEqual(M.routeOfKey('direct:u1'), { id: 'u1', kind: 'direct' })
  ok('route of key: needs "direct:" or "group:"')
  assert.strictEqual(M.selfChatLabel(undefined, 'You'), 'You'); assert.strictEqual(M.selfChatLabel(null, 'You'), 'You')
  assert.strictEqual(M.transcriptErrorKind('service-not-allowed'), 'unsupported')
  assert.strictEqual(M.transcriptErrorKind('speech-timeout'), 'empty')
  ok('self label without a name; recogniser error kinds')
}

// =============================================================== features/voicechat/voiceChatModel.ts
{
  assert.strictEqual(VOICE_CHAT_STARTED, 'group.voicechat.started') // frame/push type the web client and push.ts also match on
  assert.strictEqual(bannerFor(null, 'me', null), null)
  assert.strictEqual(bannerFor({ groupId: 5 }, 'me', null), null)
  assert.deepStrictEqual(bannerFor({ groupId: 'g' }, 'me', null), { groupId: 'g', startedBy: '' })
  assert.deepStrictEqual(bannerFor({ groupId: 'g', startedBy: 7 }, 'me', null), { groupId: 'g', startedBy: '' })
  ok('voice chat banner: needs a string group id; bad starter → ""')
  assert.deepStrictEqual(talkingLine(['', 'a'], 'me', (x) => x.toUpperCase(), 'You'), { key: 'one', name: 'A', n: 0 })
  assert.deepStrictEqual(withMe(['', 'a', 'a'], 'me'), ['a', 'me'])
  ok('voice chat: empty ids ignored')
}

secretCodeChecks()
  .then(() => console.log(`mutation round 8: ${n} checks passed`))
  .catch((e) => { console.error(e); process.exit(1) })

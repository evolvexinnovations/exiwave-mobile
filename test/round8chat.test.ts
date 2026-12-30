import './setup'
import assert from 'node:assert'
import * as E from '../src/features/chat/events'
import * as M from '../src/features/chat/round8Model'
import { richPreview } from '../src/features/chat/richKinds'
import { round8ChatStrings } from '../src/core/i18n/extra/round8chat'
import type { MessageBody } from '../src/core/crypto/envelope'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }
const HOUR = 3_600_000
const NOW = Date.parse('2026-11-02T10:00:00Z')

// ---- events: draft validation
{
  const start = new Date(NOW + 2 * HOUR)
  const r = E.validateEventDraft('ev-1', { title: '  Team lunch  ', description: ' bring food ', startsAt: start, location: ' Park ', callLink: 'https://exiwave.org/call/abc' }, NOW)
  assert.ok('event' in r)
  assert.deepStrictEqual(r.event, { id: 'ev-1', title: 'Team lunch', startsAt: start.toISOString(), description: 'bring food', location: 'Park', callLink: 'https://exiwave.org/call/abc' })
  ok('event draft: trimmed, optional fields kept')
  assert.deepStrictEqual(E.validateEventDraft('x', { title: ' ', startsAt: start }, NOW), { error: 'title' }); ok('event draft: name required')
  assert.deepStrictEqual(E.validateEventDraft('x', { title: 'A', startsAt: null }, NOW), { error: 'start' }); ok('event draft: start required')
  assert.deepStrictEqual(E.validateEventDraft('x', { title: 'A', startsAt: new Date(NOW - 2 * HOUR) }, NOW), { error: 'past' }); ok('event draft: no past start')
  assert.deepStrictEqual(E.validateEventDraft('x', { title: 'A', startsAt: start, endsAt: new Date(start.getTime() - 1) }, NOW), { error: 'end' }); ok('event draft: end after start')
  const long = E.validateEventDraft('x', { title: 'T'.repeat(150), description: 'D'.repeat(600), location: 'L'.repeat(300), startsAt: start, callLink: 'javascript:alert(1)' }, NOW)
  assert.ok('event' in long)
  assert.strictEqual(long.event.title.length, 100); assert.strictEqual(long.event.description!.length, 500); assert.strictEqual(long.event.location!.length, 200)
  assert.strictEqual(long.event.callLink, undefined)
  ok('event draft: lengths clamped (100/500/200), only http(s) call links')
}

// ---- events: RSVP and updates
{
  const ev: E.EventBody = { id: 'e', title: 'Meet', startsAt: new Date(NOW + 3 * HOUR).toISOString() }
  let x = E.applyRsvp(ev, 'u1', 'going')
  x = E.applyRsvp(x, 'u2', 'maybe')
  x = E.applyRsvp(x, 'u1', 'no')
  assert.deepStrictEqual(E.rsvpSummary(x), { going: [], maybe: ['u2'], no: ['u1'] }); ok('RSVP: latest answer per person wins')
  assert.deepStrictEqual(E.rsvpSummary(ev, 'creator'), { going: ['creator'], maybe: [], no: [] }); ok('RSVP: creator counts as going by default')
  assert.deepStrictEqual(E.rsvpSummary(E.applyRsvp(ev, 'creator', 'no'), 'creator'), { going: [], maybe: [], no: ['creator'] }); ok('RSVP: creator can change their answer')
  assert.strictEqual(E.applyRsvp(ev, 'u1', 'yes' as E.RsvpResponse), ev); ok('RSVP: unknown answers ignored')
  assert.strictEqual(E.myRsvp(x, 'u2'), 'maybe'); assert.strictEqual(E.myRsvp(x, 'zz'), null); ok('RSVP: my answer')
  const moved = E.applyEventPatch({ ...x, location: 'Old', endsAt: new Date(NOW + 4 * HOUR).toISOString() }, { title: 'Meet 2', location: '', id: 'hack', rsvps: {}, bogus: 1 })
  assert.strictEqual(moved.title, 'Meet 2'); assert.strictEqual(moved.location, undefined); assert.strictEqual(moved.id, 'e'); assert.deepStrictEqual(moved.rsvps, x.rsvps)
  ok('event update: changes allowed fields, "" clears, id/answers untouched')
  const badEnd = E.applyEventPatch(x, { endsAt: new Date(NOW).toISOString() })
  assert.strictEqual(badEnd.endsAt, undefined); ok('event update: an end before the start is dropped')
  assert.strictEqual(E.applyEventPatch(x, { canceled: true }).canceled, true); ok('event update: cancel')
  assert.deepStrictEqual(E.wireEvent(x), { id: 'e', title: 'Meet', startsAt: ev.startsAt }); ok('answers are never sent on the wire')
}

// ---- events: reminders, preview, over
{
  const ev: E.EventBody = { id: 'e', title: 'Meet', startsAt: new Date(NOW + 3 * HOUR).toISOString() }
  assert.deepStrictEqual(E.eventReminderTimes(ev, 'going', NOW), [{ kind: 'before', at: NOW + 2 * HOUR }, { kind: 'start', at: NOW + 3 * HOUR }]); ok('reminders: 1 h before and at the start')
  assert.deepStrictEqual(E.eventReminderTimes(ev, 'maybe', NOW + 2.5 * HOUR), [{ kind: 'start', at: NOW + 3 * HOUR }]); ok('reminders: only the ones still ahead')
  assert.deepStrictEqual(E.eventReminderTimes(ev, 'no', NOW), []); assert.deepStrictEqual(E.eventReminderTimes(ev, null, NOW), []); ok("reminders: none for can't go / no answer")
  assert.deepStrictEqual(E.eventReminderTimes({ ...ev, canceled: true }, 'going', NOW), []); ok('reminders: none for a canceled event')
  const body: MessageBody = { kind: 'event', event: ev, sentAt: '' }
  assert.strictEqual(E.isEventBody(body), true); assert.strictEqual(E.isEventBody({ kind: 'event', sentAt: '' }), false)
  assert.strictEqual(E.isEventBody({ kind: 'event', event: { ...ev, startsAt: 'nope' }, sentAt: '' }), false); ok('event body validated')
  assert.strictEqual(richPreview(body), '📅 Event: Meet'); assert.strictEqual(richPreview({ ...body, event: { ...ev, canceled: true } }), '📅 Canceled: Meet'); ok('event preview for chat list / notifications')
  assert.strictEqual(E.eventIsOver(ev, NOW), false); assert.strictEqual(E.eventIsOver(ev, NOW + 4.5 * HOUR), true); ok('event over: start + 1 h without an end')
}

// ---- keep in chat
{
  const base = { sentAt: new Date(NOW - 2 * 86_400_000).toISOString(), body: { ttlSeconds: 86_400 } }
  assert.strictEqual(M.shouldSweep(base, NOW), true); ok('sweep: an expired message goes')
  assert.strictEqual(M.shouldSweep({ ...base, kept: true }, NOW), false); ok('sweep: a kept message never goes')
  assert.strictEqual(M.shouldSweep({ ...base, body: {} }, NOW), false); ok('sweep: no timer → stays')
  assert.strictEqual(M.shouldSweep({ ...base, sentAt: new Date(NOW - 1000).toISOString() }, NOW), false); ok('sweep: not yet expired → stays')
  assert.strictEqual(M.canKeep({ body: {} }, 86_400), true); assert.strictEqual(M.canKeep({ body: { ttlSeconds: 60 } }, 0), true)
  assert.strictEqual(M.canKeep({ body: {} }, 0), false); assert.strictEqual(M.canKeep({ deleted: true, body: {} }, 86_400), false); ok('keep offered only where messages disappear')
}

// ---- default timer
assert.strictEqual(M.shouldApplyDefaultTimer(0, undefined, 86_400), true); ok('default timer: new chat starts with it')
assert.strictEqual(M.shouldApplyDefaultTimer(3, undefined, 86_400), false); ok('default timer: existing chats unchanged')
assert.strictEqual(M.shouldApplyDefaultTimer(0, 604_800, 86_400), false); ok("default timer: a chat's own timer wins")
assert.strictEqual(M.shouldApplyDefaultTimer(0, undefined, 0), false); ok('default timer: off does nothing')
assert.deepStrictEqual([...M.DEFAULT_TIMER_OPTIONS], [0, 86_400, 604_800, 7_776_000]); assert.ok(M.isDefaultTimerOption(604_800) && !M.isDefaultTimerOption(5)); ok('default timer options: off / 24 h / 7 days / 90 days')

// ---- reminders
{
  const morning = new Date(2026, 10, 2, 10, 15)
  const p = M.reminderPresets(morning)
  assert.deepStrictEqual(p.map((x) => x.key), ['1h', 'tonight', 'tomorrow'])
  assert.strictEqual(p[0].at.getTime(), morning.getTime() + HOUR)
  assert.strictEqual(p[1].at.getHours(), 20); assert.strictEqual(p[1].at.getDate(), 2)
  assert.strictEqual(p[2].at.getHours(), 9); assert.strictEqual(p[2].at.getDate(), 3)
  ok('reminder presets: in 1 h, tonight 8 PM, tomorrow 9 AM')
  assert.deepStrictEqual(M.reminderPresets(new Date(2026, 10, 2, 19, 30)).map((x) => x.key), ['1h', 'tomorrow']); ok('reminder presets: "tonight" hidden after 7 PM')
  assert.strictEqual(M.reminderPresets(new Date(2026, 10, 30, 22, 0))[1].at.getMonth(), 11); ok('reminder presets: tomorrow rolls over the month')
  assert.strictEqual(M.validReminderTime(new Date(NOW + 5 * 60_000), NOW), true)
  assert.strictEqual(M.validReminderTime(new Date(NOW - 1), NOW), false); assert.strictEqual(M.validReminderTime(new Date(NOW + 400 * 86_400_000), NOW), false); ok('custom reminder must be ahead and within a year')
  const c = M.combineDateTime(new Date(2026, 0, 5, 1, 2), new Date(2020, 6, 7, 18, 45))
  assert.deepStrictEqual([c.getFullYear(), c.getMonth(), c.getDate(), c.getHours(), c.getMinutes()], [2026, 0, 5, 18, 45]); ok('date + time combine')
}

// ---- search by date
{
  const msgs = [
    { id: 'a', sentAt: new Date(2026, 9, 1, 9).toISOString() },
    { id: 'b', sentAt: new Date(2026, 9, 3, 23, 59).toISOString() },
    { id: 'c', sentAt: new Date(2026, 9, 5, 0, 1).toISOString() }
  ]
  assert.strictEqual(M.firstOnOrAfter(msgs, new Date(2026, 9, 3, 15)), 'b'); ok('search by date: first message that day (from midnight)')
  assert.strictEqual(M.firstOnOrAfter(msgs, new Date(2026, 9, 4)), 'c'); ok('search by date: none that day → next one after')
  assert.strictEqual(M.firstOnOrAfter(msgs, new Date(2026, 9, 6)), null); ok('search by date: nothing after → null')
}

// ---- summarise unread
{
  assert.strictEqual(M.shouldOfferSummary(10, false), true); assert.strictEqual(M.shouldOfferSummary(9, false), false); assert.strictEqual(M.shouldOfferSummary(50, true), false)
  ok('summary banner: 10+ unread, never with Advanced chat privacy')
  const mk = (i: number, text?: string, extra: object = {}) => ({ senderId: i % 2 ? 'u1' : 'u2', sentAt: `2026-11-02T10:${String(i % 60).padStart(2, '0')}:00Z`, body: { text }, ...extra })
  const names = (u: string) => (u === 'u1' ? 'Ravi' : 'Sita')
  const items = M.buildSummaryInput([mk(1, 'hi'), mk(2, ''), mk(3, 'gone', { deleted: true }), mk(4, 'once', { body: { text: 'once', viewOnce: true } }), mk(5, ' there ')], names)
  assert.deepStrictEqual(items, [{ from: 'Ravi', text: 'hi', at: '2026-11-02T10:01:00Z' }, { from: 'Ravi', text: 'there', at: '2026-11-02T10:05:00Z' }])
  ok('summary input: text only, skips deleted / view once / empty, oldest first')
  const many = M.buildSummaryInput(Array.from({ length: 300 }, (_, i) => mk(i, `m${i}`)), names)
  assert.strictEqual(many.length, 200); assert.strictEqual(many[199].text, 'm299'); ok('summary input: at most 200, the newest')
  const big = M.buildSummaryInput(Array.from({ length: 50 }, (_, i) => mk(i, 'x'.repeat(1000))), names)
  const chars = big.reduce((a, b) => a + b.text.length + b.from.length, 0)
  assert.ok(chars <= 20_000, `chars ${chars}`); assert.ok(big.length >= 19); ok('summary input: ≤ 20,000 characters in total')
  assert.strictEqual(M.summaryLang('te'), 'te'); assert.strictEqual(M.summaryLang('fr'), 'en'); ok('summary language follows the app (te/ta/hi/en)')
}

// ---- notification actions
{
  const d = { type: 'message.new', senderId: 'u1', groupId: '' }
  assert.deepStrictEqual(M.parseChatAction(M.ACTION_REPLY, '  on my way  ', d), { kind: 'reply', key: 'direct:u1', text: 'on my way' }); ok('notification reply → direct chat, trimmed')
  assert.deepStrictEqual(M.parseChatAction(M.ACTION_REPLY, 'ok', { type: 'message.new', senderId: 'u1', groupId: 'g1' }), { kind: 'reply', key: 'group:g1', text: 'ok' }); ok('notification reply → group chat')
  assert.deepStrictEqual(M.parseChatAction(M.ACTION_REPLY, '   ', d), { kind: 'read', key: 'direct:u1' }); ok('empty reply just marks read')
  assert.deepStrictEqual(M.parseChatAction(M.ACTION_READ, undefined, d), { kind: 'read', key: 'direct:u1' }); ok('mark as read')
  assert.strictEqual(M.parseChatAction('expo.modules.notifications.actions.DEFAULT', undefined, d), null); ok('a normal tap is not an action')
  assert.strictEqual(M.parseChatAction(M.ACTION_READ, undefined, { type: 'call.missed', senderId: 'u1' }), null); ok('only message notifications')
  assert.deepStrictEqual(M.routeOfKey('group:g1'), { id: 'g1', kind: 'group' }); assert.strictEqual(M.routeOfKey('x'), null); assert.strictEqual(M.routeOfKey('channel:1'), null); ok('chat key → route')
}

// ---- self chat, transcripts
assert.strictEqual(M.selfChatLabel('Ravi', 'You'), 'Ravi (You)'); assert.strictEqual(M.selfChatLabel('  ', 'You'), 'You'); ok('message yourself label')
assert.strictEqual(M.joinTranscript([' hello ', '', 'world  again']), 'hello world again'); ok('transcript parts joined')
assert.strictEqual(M.transcriptErrorKind('audio-capture'), 'unsupported'); assert.strictEqual(M.transcriptErrorKind('language-not-supported'), 'unsupported')
assert.strictEqual(M.transcriptErrorKind('no-speech'), 'empty'); assert.strictEqual(M.transcriptErrorKind('not-allowed'), 'denied'); assert.strictEqual(M.transcriptErrorKind('network'), 'failed'); ok('transcript errors → not supported / no speech / permission / failed')

// ---- strings
{
  const en = Object.keys(round8ChatStrings.en).sort()
  for (const lang of ['te', 'ta', 'hi'] as const) {
    assert.deepStrictEqual(Object.keys(round8ChatStrings[lang]).sort(), en, `${lang} keys`)
    for (const k of en) {
      const v = (round8ChatStrings[lang] as Record<string, string>)[k]
      assert.ok(v && v.trim(), `${lang}.${k} empty`)
      const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',')
      assert.strictEqual(vars(v), vars((round8ChatStrings.en as Record<string, string>)[k]), `${lang}.${k} placeholders`)
    }
  }
  ok('every string in en, te, ta, hi with the same placeholders')
  const all = Object.values(round8ChatStrings).flatMap((o) => Object.values(o)).join(' ')
  assert.ok(!/\b(GPT|OpenAI|Claude|Anthropic|Gemini|LLM)\b/i.test(all)); ok('no model/provider names in UI text')
}

console.log(`\nround8 chat: ${n} checks passed`)

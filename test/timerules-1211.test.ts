import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import {
  validateTimerRule, statusAt, clockOffset, msUntilNextChange, defaultPeriod, afterStartPicked, withDate, withTime,
  formatDuration, timerSummary, startOfDay
} from '../src/features/privacy/timerRuleModel'
import { timer1212Strings } from '../src/core/i18n/extra/timer1212'

// 11 Dec: no past time, no crash. 12 Dec (owner): Timer Rules are one start/end period, individual chats only,
// ending by themselves. The mandatory test table from the brief, app side (server side: TimerRulesIT).
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const H = 3600_000
const now = new Date(2026, 11, 12, 16, 31).getTime() // Sat 12 Dec 2026, 4:31 pm local

// ── validation ───────────────────────────────────────────────────────────────────────────────────────
assert.equal(validateTimerRule(new Date(2026, 11, 11, 18, 0), new Date(now + 2 * H), now), 'startPast', 'past date')
assert.equal(validateTimerRule(new Date(2026, 11, 12, 10, 0), new Date(now + 2 * H), now), 'startPast', 'past time today')
assert.equal(validateTimerRule(new Date(now + H), new Date(now + 3 * H), now), null, 'future time')
assert.equal(validateTimerRule(new Date(now - 30_000), new Date(now + H), now), null, 'the current minute counts as now')
assert.equal(validateTimerRule(new Date(now + 3 * H), new Date(now + 2 * H), now), 'endBeforeStart', 'end before start')
assert.equal(validateTimerRule(new Date(now + 2 * H), new Date(now + 2 * H), now), 'endBeforeStart', 'end equal to start')
assert.equal(validateTimerRule(new Date(now - 5 * H), new Date(now - H), now), 'startPast')
assert.equal(validateTimerRule(new Date(now), new Date(now - 60_000), now), 'endPast')
assert.equal(validateTimerRule(new Date(now + H), new Date(now + 91 * 24 * H), now), 'tooLong')
assert.equal(validateTimerRule(new Date(now + 400 * 24 * H), new Date(now + 401 * 24 * H), now), 'tooFar')
assert.equal(validateTimerRule(null, new Date(now + H), now), 'missingStart')
assert.equal(validateTimerRule(new Date(now), new Date('nonsense'), now), 'missingEnd', 'invalid date is not a crash')
ok('past date / past time today rejected, future accepted, end before start rejected, nonsense handled')

// ── status: active only inside the period, expires by itself ────────────────────────────────────────
const s0 = new Date(now + H).toISOString(), e0 = new Date(now + 3 * H).toISOString()
assert.equal(statusAt(s0, e0, now), 'SCHEDULED')
assert.equal(statusAt(s0, e0, now + H), 'ACTIVE', 'active from the start')
assert.equal(statusAt(s0, e0, now + 3 * H - 1), 'ACTIVE')
assert.equal(statusAt(s0, e0, now + 3 * H), 'EXPIRED', 'expired exactly at the end')
assert.equal(statusAt(s0, e0, now + 30 * 24 * H), 'EXPIRED', 'reopening the app much later: still expired')
assert.equal(statusAt('x', 'y', now), 'EXPIRED', 'unreadable data never shows as restricting')
assert.equal(timerSummary([], now), 'OFF')
assert.equal(timerSummary([{ startsAt: s0, endsAt: e0 }], now), 'SCHEDULED')
assert.equal(timerSummary([{ startsAt: s0, endsAt: e0 }, { startsAt: new Date(now - H).toISOString(), endsAt: e0 }], now), 'ACTIVE')
assert.equal(timerSummary([{ startsAt: new Date(now - 3 * H).toISOString(), endsAt: new Date(now - H).toISOString() }], now), 'OFF', 'an expired rule reads Off in the list')
ok('Scheduled → Active → Expired at the exact instants, also after reopening')

// ── wrong phone clock / timezone ────────────────────────────────────────────────────────────────────
assert.equal(clockOffset(new Date(now).toISOString(), now + 2000), 0, 'network delay ignored')
assert.equal(clockOffset(new Date(now).toISOString(), now + 2 * H), -2 * H, 'phone 2 h fast: corrected')
assert.equal(clockOffset(undefined, now), 0)
assert.equal(clockOffset('garbage', now), 0)
// Instants: the same rule in any timezone is the same moment (statusAt works on epoch ms only).
assert.equal(statusAt('2026-12-12T11:00:00Z', '2026-12-12T13:00:00Z', Date.parse('2026-12-12T16:30:00+05:30')), 'ACTIVE')
assert.equal(statusAt('2026-12-12T11:00:00Z', '2026-12-12T13:00:00Z', Date.parse('2026-12-12T05:00:00-08:00')), 'EXPIRED')
ok('a wrong phone clock is corrected; changing timezone never moves the end')

// ── re-render exactly at the next change (no polling) ──────────────────────────────────────────────
assert.equal(msUntilNextChange([{ startsAt: s0, endsAt: e0 }], now), H)
assert.equal(msUntilNextChange([{ startsAt: s0, endsAt: e0 }], now + 2 * H), H)
assert.equal(msUntilNextChange([{ startsAt: s0, endsAt: e0 }], now + 4 * H), null)
ok('the screen wakes exactly at the next start/end')

// ── pickers ─────────────────────────────────────────────────────────────────────────────────────────
const d = defaultPeriod(now)
assert.ok(d.start.getTime() > now && d.start.getMinutes() % 5 === 0 && d.end.getTime() - d.start.getTime() === H, 'default: next 5-minute mark, 1 hour')
assert.equal(validateTimerRule(d.start, d.end, now), null)
const pickedToday9am = withDate(new Date(2026, 11, 20, 9, 0), new Date(now)) // date set to today, time still 9 am
const fixed = afterStartPicked(pickedToday9am, new Date(2026, 11, 20, 10, 0), new Date(2026, 11, 20, 9, 0), now)
assert.ok(fixed.start.getTime() > now, 'picking today with an earlier time moves the start to now, not into the past')
assert.ok(fixed.end.getTime() > fixed.start.getTime())
assert.equal(withTime(new Date(2026, 11, 20), new Date(2026, 0, 1, 7, 45)).getHours(), 7)
assert.equal(startOfDay(now).getHours(), 0)
assert.equal(formatDuration(45 * 60_000), '45 min')
assert.equal(formatDuration(2.5 * H), '2 h 30 min')
assert.equal(formatDuration(76 * H), '3 d 4 h')
ok('past days can’t be picked; a picked date never leaves the start in the past; duration shown')

// ── wiring ──────────────────────────────────────────────────────────────────────────────────────────
const sc = read('src/app/privacy/time-rules.tsx')
assert.ok(sc.includes('privacyApi.setTimer(channel, effectiveStart.toISOString(), end.toISOString())'))
assert.ok(sc.includes('privacyApi.clearTimer(channel)'))
assert.ok(sc.includes("disabled={!!err}"), 'Save disabled while invalid')
assert.ok(sc.includes('setServerError(errorMessage(e))'), 'server refusal shown inline, form kept, no crash')
assert.ok(sc.includes("s('tr12.groups')"), 'says groups are not affected')
assert.ok(sc.includes('msUntilNextChange(rules') && sc.includes("invalidateQueries({ queryKey: ['policy'] })"), 'status flips on time and re-syncs')
assert.ok(sc.includes('policy.isLoading') && sc.includes("s('tr12.loadError')"), 'loading and error states')
assert.ok(!sc.includes('replaceSchedule'), 'the old weekly schedule is gone from the screen')
const field = read('src/features/privacy/DateTimeField.tsx')
assert.ok(field.includes('minimumDate: minDay') && field.includes('DateTimePickerAndroid.open({'), 'no past days; Android picker opened imperatively')
assert.ok(field.includes("console.warn('[timer-rules] picker failed to open'"), 'a picker error is logged, not a crash')
assert.ok(read('src/modules/privacy.ts').includes('`/privacy/policy/timer/${channel}`'))
assert.ok(read('src/features/privacy/privacyRows.tsx').includes('timerSummary(p?.timerRules ?? []'))
ok('screen: save / turn off / inline errors / groups note / live status / loading + error states')

for (const lang of ['te', 'ta', 'hi'] as const) for (const k of Object.keys(timer1212Strings.en)) assert.ok((timer1212Strings[lang] as Record<string, string>)[k], `${lang} ${k}`)
ok('all wording in 4 languages')
console.log(`timerules-1211: ${n} checks passed`)

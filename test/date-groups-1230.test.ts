import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildActivityYears } from '../src/features/home/dateGroups'

// 30 Dec (owner): By-month / By-year must let you browse previous months and years.
type C = { key: string; times: string[]; created?: string }
const swetha: C = { key: 'swetha', times: ['2025-11-03T10:00:00', '2026-10-12T09:00:00', '2026-12-29T16:00:00'] }
const bala: C = { key: 'bala', times: ['2026-10-01T08:00:00', '2026-10-20T08:00:00'] }
const kavya: C = { key: 'kavya', times: ['2026-12-01T08:00:00'] }
const newGroup: C = { key: 'group', times: [], created: '2026-11-15T12:00:00' }
const years = buildActivityYears([swetha, bala, kavya, newGroup], (c) => c.times, (c) => c.created)

assert.deepEqual(years.map((y) => y.year), [2026, 2025], 'previous years appear')
const y26 = years[0]
assert.deepEqual(y26.months.map((m) => m.month), [11, 10, 9], 'Dec, Nov, Oct 2026 — not only the current month')
const dec = y26.months[0], nov = y26.months[1], oct = y26.months[2]
assert.deepEqual(dec.convs.map((c) => c.key), ['swetha', 'kavya'], 'December: latest first')
assert.deepEqual(nov.convs.map((c) => c.key), ['group'], 'a group with no messages sits in the month it was made')
assert.deepEqual(oct.convs.map((c) => c.key), ['bala', 'swetha'], 'October: Bala (20th) before Swetha (12th) — a chat shows in every month it was active')
assert.equal(oct.count, 2)
// By-year: each chat once per year, by its latest message that year
assert.deepEqual(y26.convs.map((c) => c.key), ['swetha', 'kavya', 'group', 'bala'])
assert.equal(y26.monthsActive, 3)
assert.deepEqual(years[1].months.map((m) => m.month), [10], 'November 2025')
assert.deepEqual(years[1].convs.map((c) => c.key), ['swetha'])
// bad dates are skipped, an empty chat with no date is left out
assert.deepEqual(buildActivityYears([{ key: 'x', times: ['nope'] } as C], (c) => c.times, () => undefined), [])
console.log('ok grouping')

const home = readFileSync('src/app/(tabs)/index.tsx', 'utf8')
assert.ok(home.includes('buildActivityYears(filtered, (c) => (byConversation[c.key] ?? []).map((m) => m.sentAt), fallback)'), 'home uses message history')
assert.ok(!home.includes('function buildYears('), 'old last-message-only grouping removed')
console.log('date-groups-1230 ok')

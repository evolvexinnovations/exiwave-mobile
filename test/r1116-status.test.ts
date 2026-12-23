// The tester's phone is in India: run the day maths in IST (must be set before any Date is made).
process.env.TZ = 'Asia/Kolkata'

import assert from 'node:assert'
import {
  parseStatusTime, calendarDayDiff, statusTimeLabel, viewerEntries, likeCount, nextLike, likeUnsupported,
  withAllowShare, canShareStatus, mergeGalleryPages, clipLength, imageMimeFromName, gridTileSize, editorMaxHeight
} from '../src/features/status/r1116Model'
import { audienceFor } from '../src/features/status/audience'
import { charLimit, clampChars, videoNeedsPreparing, MAX_VIDEO_BYTES } from '../src/features/status/statusRules'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

const fmt = {
  time: (d: Date) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`,
  date: (d: Date) => `${d.getDate()}/${d.getMonth() + 1}`
}
const labels = { today: 'Today, {time}', yesterday: 'Yesterday, {time}', date: '{date}, {time}' }
const now = Date.parse('2026-11-16T04:30:00Z') // 16 Nov 10:00 IST

// ---- 38: "Today, 10:30 AM" / "Yesterday, 6:45 PM" / date — never "Yesterday" for today's status
assert.strictEqual(statusTimeLabel('2026-11-16T04:00:00Z', now, fmt, labels), 'Today, 9:30')
// Posted 01:30 IST = 15 Nov 20:00 UTC: still TODAY on an Indian phone.
assert.strictEqual(statusTimeLabel('2026-11-15T20:00:00Z', now, fmt, labels), 'Today, 1:30')
ok('a status from early this morning (still yesterday in UTC) says "Today"')
// A zone-less server value is UTC: new Date() read it as local time and moved it 5½ h back → "Yesterday".
assert.strictEqual(statusTimeLabel('2026-11-15T20:00:00', now, fmt, labels), 'Today, 1:30')
assert.notStrictEqual(new Date('2026-11-15T20:00:00').getDate(), new Date(now).getDate(), 'the old parsing really was off by a day')
ok('a timestamp without a zone is read as UTC (the cause of the wrong "Yesterday")')
assert.strictEqual(parseStatusTime('2026-11-16T04:00:00.123456789Z'), Date.parse('2026-11-16T04:00:00.123Z'))
assert.strictEqual(parseStatusTime('2026-11-16T09:30:00+05:30'), Date.parse('2026-11-16T04:00:00Z'))
assert.strictEqual(parseStatusTime('2026-11-16T09:30:00+0530'), Date.parse('2026-11-16T04:00:00Z'))
assert.strictEqual(parseStatusTime('2026-11-16 04:00'), Date.parse('2026-11-16T04:00:00Z'))
assert.strictEqual(parseStatusTime('garbage'), null)
assert.strictEqual(parseStatusTime(null), null)
assert.strictEqual(statusTimeLabel('nope', now, fmt, labels), '')
ok('nanosecond fractions, +05:30 / +0530 offsets and bad input are handled')
assert.strictEqual(statusTimeLabel('2026-11-15T13:15:00Z', now, fmt, labels), 'Yesterday, 18:45')
assert.strictEqual(statusTimeLabel('2026-11-14T18:29:00Z', now, fmt, labels), '14/11, 23:59') // 23:59 IST on the 14th
ok('yesterday evening says "Yesterday, 6:45 PM"; older ones show the date')
assert.strictEqual(statusTimeLabel('2026-11-16T05:00:00Z', now, fmt, labels), 'Today, 10:00')
ok('a time slightly ahead of the phone clock is "Today" at the phone\'s time, never a future day')
assert.strictEqual(calendarDayDiff(new Date(2026, 2, 28, 23, 0), new Date(2026, 2, 29, 1, 0)), 1)
assert.strictEqual(calendarDayDiff(new Date(2026, 10, 16, 0, 1), new Date(2026, 10, 16, 23, 59)), 0)
assert.strictEqual(calendarDayDiff(new Date(2025, 11, 31, 22, 0), new Date(2026, 0, 1, 1, 0)), 1)
ok('calendar day difference uses local dates (midnight, month and year boundaries)')

// ---- 33: likes in "Viewed by"
assert.deepStrictEqual(viewerEntries({ viewers: ['a', 'b'] }), [{ id: 'a', liked: false }, { id: 'b', liked: false }])
ok('old server (only viewers): plain list, no hearts, order kept')
{
  const rows = viewerEntries({
    viewers: ['a', 'b', 'c'],
    views: [{ userId: 'a', viewedAt: '2026-11-16T04:00:00Z' }, { userId: 'b', viewedAt: '2026-11-16T04:10:00Z', liked: true }, { userId: 'c', viewedAt: '2026-11-16T04:20:00Z' }]
  })
  assert.deepStrictEqual(rows.map((r) => [r.id, r.liked]), [['b', true], ['c', false], ['a', false]])
  assert.strictEqual(likeCount({ viewers: ['a', 'b', 'c'], views: [{ userId: 'b', liked: true }] }), 1)
  assert.strictEqual(likeCount({ viewers: ['a'], likeCount: 4 }), 4)
  assert.strictEqual(likeCount({ viewers: ['a', 'b'], likes: ['a'] }), 1)
  assert.strictEqual(likeCount(null), 0)
  assert.strictEqual(viewerEntries({ viewers: ['a', 'a'], views: [{ userId: 'a', liked: true }] }).length, 1)
}
ok('new server: people who liked come first with a heart, then newest views; nobody twice; like count')
assert.deepStrictEqual(nextLike(false, false), { liked: true, call: 'like' })
assert.deepStrictEqual(nextLike(true, false), { liked: false, call: 'unlike' })
assert.deepStrictEqual(nextLike(false, true), { liked: false, call: null })
assert.ok(likeUnsupported(404) && likeUnsupported(405) && !likeUnsupported(500) && !likeUnsupported(null))
ok('like toggles (never on my own status); 404/405 = old server, fails quietly')

// ---- 36: Allow sharing travels inside the status body
assert.deepStrictEqual(withAllowShare({ kind: 'text', text: 'hi' }, true), { kind: 'text', text: 'hi' })
assert.deepStrictEqual(withAllowShare({ kind: 'text', text: 'hi' }, false), { kind: 'text', text: 'hi', allowShare: false })
assert.strictEqual(canShareStatus({ kind: 'image' }, false), true)
assert.strictEqual(canShareStatus({ kind: 'image', allowShare: false }, false), false)
assert.strictEqual(canShareStatus({ kind: 'image', allowShare: false }, true), true)
assert.strictEqual(canShareStatus(null, false), false)
ok('sharing off hides Share/Save for viewers (old statuses and my own stay shareable)')

// ---- 55: media picker grid
assert.deepStrictEqual(mergeGalleryPages([{ id: '1' }, { id: '2' }], [{ id: '2' }, { id: '3' }]).map((x) => x.id), ['1', '2', '3'])
assert.strictEqual(clipLength(7.4), '0:07')
assert.strictEqual(clipLength(65), '1:05')
assert.strictEqual(clipLength(3723), '1:02:03')
assert.strictEqual(clipLength(undefined), '0:00')
assert.strictEqual(imageMimeFromName('IMG_1.HEIC'), 'image/heic')
assert.strictEqual(imageMimeFromName('a.png'), 'image/png')
assert.strictEqual(imageMimeFromName(undefined), 'image/jpeg')
assert.strictEqual(gridTileSize(360, 3, 3, 2), 116)
assert.strictEqual(gridTileSize(100, 3, 3, 2), 60)
ok('gallery pages merge without duplicates; video lengths; image types; tile size')

// ---- 98–100: the text editor fits above the keyboard
assert.strictEqual(editorMaxHeight(600, false, 42), 584)
assert.strictEqual(editorMaxHeight(300, true, 42), 258)
assert.strictEqual(editorMaxHeight(40, true, 42), 84)
ok('editor height = space left above the keyboard (minus the counter), at least two lines')

// ---- 18 / 19 / 20 (verified, already fixed): video fit, character limit, audience
assert.ok(videoNeedsPreparing(65_000, 1_000) && videoNeedsPreparing(10_000, MAX_VIDEO_BYTES + 1) && !videoNeedsPreparing(30_000, 5_000_000)) // 60 s limit (TC-151)
assert.deepStrictEqual(charLimit('x'.repeat(650), 700), { count: 650, left: 50, showCounter: true, reached: false, state: 'near' })
assert.strictEqual(clampChars('😀'.repeat(5), 3), '😀😀😀')
assert.deepStrictEqual(audienceFor({ mode: 'CONTACTS_EXCEPT', except: [], only: [] }), { audience: 'CONTACTS' })
ok('long/big videos are prepared, the counter and limit work, audience rules unchanged')

console.log(`\nr1116-status: ${n} groups passed`)

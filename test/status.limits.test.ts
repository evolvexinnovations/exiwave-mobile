import assert from 'node:assert'
import { charLimit, clampChars, statusTextSize, videoNeedsPreparing, isActive, TEXT_MAX_CHARS, CAPTION_MAX_CHARS, MAX_VIDEO_BYTES } from '../src/features/status/statusRules'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ---- long text: counter near the limit, message at the limit, never more than the limit
assert.deepStrictEqual(charLimit('hello', TEXT_MAX_CHARS), { count: 5, left: 695, showCounter: false, reached: false, state: 'normal' })
assert.deepStrictEqual(charLimit('x'.repeat(650), TEXT_MAX_CHARS), { count: 650, left: 50, showCounter: true, reached: false, state: 'near' })
assert.deepStrictEqual(charLimit('x'.repeat(700), TEXT_MAX_CHARS), { count: 700, left: 0, showCounter: true, reached: true, state: 'reached' })
assert.strictEqual(charLimit('x'.repeat(250), CAPTION_MAX_CHARS).left, 50)
ok('the counter shows how many characters are left near the limit, and says when it is reached')
assert.strictEqual([...clampChars('a'.repeat(5000), TEXT_MAX_CHARS)].length, 700)
const emoji = '😀'.repeat(701)
assert.strictEqual([...clampChars(emoji, TEXT_MAX_CHARS)].length, 700)
assert.ok(!clampChars('ab😀', 3).endsWith('\uD83D')) // never splits an emoji
assert.strictEqual(clampChars('short', 700), 'short')
ok('pasting thousands of characters is cut to the limit without breaking emoji')
let prev = 99
for (const len of [10, 60, 200, 400, 700]) { const z = statusTextSize(len); assert.ok(z.fontSize <= prev && z.lineHeight > z.fontSize); prev = z.fontSize }
assert.ok(statusTextSize(700).fontSize <= 16)
ok('long text statuses get smaller text so all 700 characters fit on one screen')

// ---- video: any length / size is prepared (cut to 30 s, shrunk) instead of refused
assert.ok(!videoNeedsPreparing(12_000, 3_000_000))
assert.ok(videoNeedsPreparing(65_000, 3_000_000))      // longer than 60 s → trimmed to 60 s (TC-151; was 30 s)
assert.ok(!videoNeedsPreparing(45_000, 3_000_000))     // 45 s now fits
assert.ok(videoNeedsPreparing(20_000, 80_000_000))     // bigger than 25 MB → shrunk
assert.ok(!videoNeedsPreparing(60_300, MAX_VIDEO_BYTES))
assert.ok(!videoNeedsPreparing(undefined, undefined))
ok('only videos longer than 60 s or bigger than the upload limit are converted; the rest go up as they are')

// ---- no ring for expired statuses
const now = Date.parse('2026-11-04T12:00:00Z')
assert.ok(isActive('2026-11-04T12:00:01Z', now)); assert.ok(!isActive('2026-11-04T11:59:59Z', now))
const keep = (list: { id: string; expiresAt: string }[]) => list.filter((x) => isActive(x.expiresAt, now)).map((x) => x.id)
assert.deepStrictEqual(keep([{ id: 'a', expiresAt: '2026-11-04T11:00:00Z' }, { id: 'b', expiresAt: '2026-11-05T00:00:00Z' }]), ['b'])
ok('an expired status (left over in the cache) no longer shows a ring')

console.log(`status limits & rings: ${n} checks passed`)

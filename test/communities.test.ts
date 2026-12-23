import assert from 'node:assert'
import { badgeDisplay, badgeA11y, SECTOR_COLOR, SECTORS, BADGE_SIZE } from '../src/features/communities/sectors'
import type { BadgeView } from '../src/modules/types'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }
const base: BadgeView = { sector: 'JOBS', status: 'VERIFIED', active: true, level: 'ORGANIZATION_IDENTITY', label: 'Organization Verified', orgName: 'Acme', verifiedAt: '2026-10-01T00:00:00Z', expiresAt: '2027-10-01T00:00:00Z', reviewNeeded: false, explanation: '' }

assert.deepStrictEqual(SECTORS, ['GOVERNMENT', 'JOBS', 'EDUCATION', 'BUSINESS']); ok('exactly four sectors')
assert.deepStrictEqual(SECTOR_COLOR, { GOVERNMENT: '#1877F2', JOBS: '#16A34A', EDUCATION: '#7C3AED', BUSINESS: '#EA580C' }); ok('exact sector colors')
assert.deepStrictEqual(BADGE_SIZE, { compact: 16, standard: 18, large: 24 }); ok('badge sizes 16/18/24')
assert.strictEqual(badgeDisplay(base).check, true); ok('active verification draws the check')
for (const status of ['UNVERIFIED', 'PENDING', 'REJECTED', 'SUSPENDED', 'REVOKED', 'EXPIRED'] as const) {
  assert.strictEqual(badgeDisplay({ ...base, status, active: false }).check, false)
}
ok('pending / rejected / suspended / revoked / expired never draw a check')
assert.strictEqual(badgeDisplay({ ...base, active: false }).check, false); ok('server says inactive → no check, whatever the status says')
assert.strictEqual(badgeDisplay({ ...base, status: 'PENDING', active: true }).check, false); ok('inconsistent data fails closed')
const review = badgeDisplay({ ...base, reviewNeeded: true, active: false })
assert.strictEqual(review.check, false); assert.strictEqual(review.statusKey, 'review'); ok('under review after a sector change → no check, says "under review"')
assert.strictEqual(badgeDisplay(null).check, false); assert.strictEqual(badgeDisplay(undefined).statusKey, 'UNVERIFIED'); ok('no data → unverified')
assert.strictEqual(badgeA11y('Jobs & Careers', 'Organization Verified', 'Verified'), 'Jobs & Careers — Organization Verified'); ok('screen-reader label names sector and level (not just a color)')
assert.strictEqual(badgeA11y('Jobs & Careers', null, 'Not verified'), 'Jobs & Careers — Not verified'); ok('unverified label')
console.log(`communities: ${n} checks passed`)
